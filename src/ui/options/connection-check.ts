// Options > Entegrasyonlar: Bağlantı testi, kopyalanabilir rapor ve BT için alan adları.

import type { MessageKey } from '@/i18n';
import { sendMessage, type RunConnectionCheckResponse } from '@/messaging/protocol';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import {
  NETWORK_COUNTERS,
  NETWORK_OUTCOMES,
  type ConnectionProbe,
  type NetworkCounter,
  type NetworkStats,
} from '@/shared/integrations/network-outcome';

import { showToast, t } from './settings/shared';

const LABELS: Record<NetworkCounter, MessageKey> = {
  ok: 'connOutcomeOk',
  dropped: 'connOutcomeDropped',
  timeout: 'connOutcomeTimeout',
  page: 'connOutcomePage',
  proxyAuth: 'connOutcomeProxyAuth',
  rateLimited: 'connOutcomeRateLimited',
  serverError: 'connOutcomeServerError',
  retried: 'connOutcomeRetried',
  skipped: 'connOutcomeSkipped',
};

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;

function sourceName(id: string): string {
  return t((getCatalogEntry(id)?.displayNameKey ?? id) as MessageKey);
}

function describeProbe({ outcomes, medianMs }: ConnectionProbe): string {
  const reached = outcomes.filter((outcome) => outcome === 'ok').length;
  const problems = NETWORK_OUTCOMES
    .filter((outcome) => outcome !== 'ok' && outcomes.includes(outcome))
    .map((outcome) => t(LABELS[outcome]));
  return [
    t('connReached', { n: reached, total: outcomes.length }),
    ...(medianMs == null ? [] : [`${medianMs} ms`]),
    ...problems,
  ].join(', ');
}

function describeSession(counters: NetworkStats[string] | undefined): string {
  const counts = NETWORK_COUNTERS
    .filter((name) => (counters?.[name] ?? 0) > 0)
    .map((name) => `${counters![name]} ${t(LABELS[name])}`);
  return counts.length ? t('connSession', { counts: counts.join(', ') }) : '';
}

/** Versions, outcomes and counts only: the user hands this to someone else. */
export function connectionReport({ probes, stats }: RunConnectionCheckResponse): string {
  const chromeVersion = /Chrome\/[\d.]+/.exec(navigator.userAgent)?.[0] ?? '';
  return [
    `SkuldSight SOC ${chrome.runtime.getManifest().version} · ${chromeVersion} · ${new Date().toISOString()}`,
    t('connReportNote'),
    '',
    ...probes.flatMap((probe) => {
      const session = describeSession(stats[probe.id]);
      return [`${sourceName(probe.id)}: ${describeProbe(probe)}`, ...(session ? [`  ${session}`] : [])];
    }),
  ].join('\n');
}

export function connectionHosts(ids: string[]): string {
  const hosts = ids.flatMap((id) => getCatalogEntry(id)?.origins ?? []).map((origin) => new URL(origin).hostname);
  return [...new Set(hosts)].join('\n');
}

function renderRow(probe: ConnectionProbe, stats: NetworkStats): HTMLLIElement {
  const row = document.createElement('li');
  row.className = 'connection-row';
  row.classList.toggle('has-problem', probe.outcomes.some((outcome) => outcome !== 'ok'));
  const head = document.createElement('div');
  head.className = 'connection-row-head';
  const name = document.createElement('span');
  name.className = 'connection-name';
  name.textContent = sourceName(probe.id);
  const result = document.createElement('span');
  result.className = 'connection-result';
  result.textContent = describeProbe(probe);
  head.append(name, result);
  row.append(head);
  const session = describeSession(stats[probe.id]);
  if (session) {
    const line = document.createElement('p');
    line.className = 'connection-session';
    line.textContent = session;
    row.append(line);
  }
  return row;
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast(t('connCopied'), 'success');
  } catch {
    showToast(t('connCopyFailed'), 'error');
  }
}

export function bindConnectionCheck(): void {
  const run = byId<HTMLButtonElement>('btn-connection-run');
  const report = byId<HTMLButtonElement>('btn-connection-report');
  const hosts = byId<HTMLButtonElement>('btn-connection-hosts');
  const status = byId('connection-status');
  const list = byId('connection-list');
  if (!run || !report || !hosts || !status || !list) return;
  let last: RunConnectionCheckResponse | null = null;

  const setStatus = (key: MessageKey | null): void => {
    status.hidden = key === null;
    status.textContent = key ? t(key) : '';
  };

  run.addEventListener('click', () => {
    void (async () => {
      run.disabled = true;
      setStatus('connRunning');
      try {
        const result = await sendMessage('RUN_CONNECTION_CHECK');
        if (!result?.ok) throw new Error('refused');
        last = result;
        list.replaceChildren(...result.probes.map((probe) => renderRow(probe, result.stats)));
        const empty = result.probes.length === 0;
        list.hidden = report.hidden = hosts.hidden = empty;
        setStatus(empty ? 'connNoSources' : null);
      } catch {
        setStatus('connFailed');
      } finally {
        run.disabled = false;
      }
    })();
  });
  report.addEventListener('click', () => {
    if (last) void copy(connectionReport(last));
  });
  hosts.addEventListener('click', () => {
    if (last) void copy(connectionHosts(last.probes.map(({ id }) => id)));
  });
}
