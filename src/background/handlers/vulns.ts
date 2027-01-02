// Heimdal: push olayları, saatlik takip kontrolü ve Heimdal sekmesinin mesajları.

import {
  checkWatchlist, getVulnDetail, getVulnLevels, getVulnState, handleVulnPush, markInboxRead, movePushSubscription, noteWatched,
  repairVulnPush, searchVulns, sendTestPush, setVulnPrefs, setWatched, VULN_WATCH_ALARM, VulnError, type VulnErrorCode,
} from '@/services/vulns';
import { logBackgroundError } from '@/shared/log-background-error';
import { checkContentScanRateLimit } from '@/messaging/sender-guards';
import { vulnProduct, type VulnLevel } from '@/shared/vulns';

import { openVuln } from './context-menu';
import type { MessageHandlerRegistrar } from './message-handler-registry';

interface WorkerEvent {
  waitUntil: (work: Promise<unknown>) => void;
}
interface WorkerPushEvent extends WorkerEvent {
  data?: { json: () => unknown } | null;
}

function readPush(event: WorkerPushEvent): unknown {
  try {
    return event.data?.json();
  } catch {
    return null;
  }
}

/** Call it while the worker starts, before any await: Chrome delivers the push that woke it only then. */
export function registerVulnEvents(): void {
  const listen = globalThis.addEventListener as (type: string, listener: (event: never) => void) => void;
  listen('push', (event: WorkerPushEvent) => {
    event.waitUntil(handleVulnPush(readPush(event)).catch((err) => logBackgroundError('vulns:push', err)));
  });
  listen('pushsubscriptionchange', (event: WorkerEvent) => {
    event.waitUntil(movePushSubscription().catch((err) => logBackgroundError('vulns:pushMove', err)));
  });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === VULN_WATCH_ALARM) {
      void checkWatchlist().catch((err) => logBackgroundError('vulns:watch', err));
    }
  });
  const repair = (): void => {
    void repairVulnPush().catch((err) => logBackgroundError('vulns:pushRepair', err));
  };
  chrome.runtime.onStartup.addListener(repair);
  chrome.runtime.onInstalled.addListener(repair);
}

async function answer<T extends object>(work: () => Promise<T>): Promise<({ ok: true } & T) | { ok: false; code: VulnErrorCode }> {
  try {
    return { ok: true, ...(await work()) };
  } catch (error) {
    if (error instanceof VulnError) return { ok: false, code: error.code };
    logBackgroundError('vulns:message', error);
    return { ok: false, code: 'server' };
  }
}

export function registerVulnMessageHandlers(register: MessageHandlerRegistrar): void {
  register('GET_VULN_STATE', () => answer(async () => ({ state: await getVulnState() })));

  register('SET_VULN_PREFS', (prefs) =>
    answer(async () => ({ state: await setVulnPrefs({ ...prefs, minLevel: prefs.minLevel as VulnLevel }) })));

  register('SEARCH_VULNS', ({ query }) => answer(() => searchVulns(query)));

  register('GET_VULN', ({ cve }) => answer(async () => {
    const vuln = await getVulnDetail(cve);
    // What is on screen now needs no notification later.
    await noteWatched(cve, { level: vuln.level, kev: vuln.kev, kevDue: vuln.kevDue });
    await markInboxRead(cve);
    return { vuln };
  }));

  register('GET_VULN_LEVELS', ({ cves }) => answer(async () => ({ vulns: await getVulnLevels(cves) })));

  register('GET_VULN_CARD', ({ cve }, sender) => answer(async () => {
    // Shares the tab's budget for scans: a hostile page must not use up Heimdal's limit.
    if (!checkContentScanRateLimit(sender?.tab?.id ?? 0).ok) throw new VulnError('rateLimited');
    const vuln = await getVulnDetail(cve);
    const { level, title, reason, otherSources } = vuln;
    return { card: { cve, level, title, product: vulnProduct(vuln), reason, otherSources } };
  }));

  register('OPEN_VULN', async ({ cve }, sender) => {
    // No await before it: the side panel opens only inside the click's user gesture.
    openVuln(cve, sender?.tab?.windowId ?? 0);
    return { ok: true };
  });

  register('MARK_VULNS_READ', () => answer(async () => {
    await markInboxRead();
    return {};
  }));

  register('SET_VULN_WATCHED', ({ on, ...vuln }) => answer(async () => {
    await setWatched({ ...vuln, level: vuln.level as VulnLevel }, on);
    return {};
  }));

  register('TEST_VULN_PUSH', () => answer(async () => {
    await sendTestPush();
    return {};
  }));
}
