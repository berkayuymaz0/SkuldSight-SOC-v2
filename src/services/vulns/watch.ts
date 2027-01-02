// Takip edilen CVE'ler: saatte bir seviye, KEV girişi ve KEV yama tarihi kontrolü.

import type { VulnBrief } from '@/core/schemas/vulns';
import { t } from '@/i18n';
import { showVulnNotification } from '@/services/notifications';
import { ensureUiLangHydrated } from '@/services/settings/uimode';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { MAX_WATCHED, vulnProduct, type VulnWatch } from '@/shared/vulns';

import { fetchVulnBrief, forgetVulnDetail, VulnError } from './client';
import { addInboxEntries, type NewVulnEntry } from './inbox';
import { getVulnPrefs, readList, updateList } from './store';

export const VULN_WATCH_ALARM = 'vtVulnWatch';
const CHECK_MINUTES = 60;
const REMIND_MS = 7 * 86_400_000;
const DAY_MS = 86_400_000;

export const readWatchlist = (): Promise<VulnWatch[]> => readList<VulnWatch>(STORAGE_KEYS.vulnWatch);
const updateWatchlist = (change: (list: VulnWatch[]) => VulnWatch[]): Promise<VulnWatch[]> =>
  updateList<VulnWatch>(STORAGE_KEYS.vulnWatch, change);

/** Exists only while it has something to do. */
export async function ensureVulnWatchAlarm(): Promise<void> {
  const needed = (await getVulnPrefs()).enabled && (await readWatchlist()).length > 0;
  const existing = await chrome.alarms.get(VULN_WATCH_ALARM);
  if (!needed) {
    if (existing) await chrome.alarms.clear(VULN_WATCH_ALARM);
    return;
  }
  // Recreating it at every worker start would postpone the next check.
  if (existing?.periodInMinutes !== CHECK_MINUTES) {
    await chrome.alarms.create(VULN_WATCH_ALARM, { periodInMinutes: CHECK_MINUTES });
  }
}

/** The last day itself still counts. */
function isDueSoon(kevDue: string): boolean {
  const left = Date.parse(kevDue) + DAY_MS - Date.now();
  return left > 0 && left <= REMIND_MS + DAY_MS;
}

export async function setWatched(vuln: Pick<VulnWatch, 'cve' | 'level' | 'title' | 'product' | 'kev' | 'kevDue'>, on: boolean): Promise<void> {
  let full = false;
  await updateWatchlist((list) => {
    const others = list.filter(({ cve }) => cve !== vuln.cve);
    if (!on) return others;
    if (others.length !== list.length) return list;
    full = others.length >= MAX_WATCHED;
    if (full) return list;
    const { cve, level, title, product, kev, kevDue } = vuln;
    // Whoever follows it now has just seen a deadline that is this close.
    return [{ cve, level, title, product, kev, kevDue, remindedDue: isDueSoon(kevDue) ? kevDue : '', addedAt: Date.now() }, ...list];
  });
  await ensureVulnWatchAlarm();
  if (full) throw new VulnError('watchFull');
}

/** Takes over a level the user has seen or been told about. */
export async function noteWatched(cve: string, known: Partial<Pick<VulnWatch, 'level' | 'kev' | 'kevDue'>>): Promise<void> {
  if ((await readWatchlist()).some((item) => item.cve === cve)) {
    await updateWatchlist((list) => list.map((item) => (item.cve === cve ? { ...item, ...known } : item)));
  }
}

function changesOf(before: VulnWatch, now: VulnBrief): NewVulnEntry[] {
  const base = {
    cve: now.cve, level: now.level, from: before.level, title: now.title || before.title,
    product: vulnProduct(now) || before.product, reason: '', at: Date.now(),
  };
  return [
    ...(now.level > before.level ? [{ ...base, kind: 'level' as const }] : []),
    ...(now.kev && !before.kev ? [{ ...base, kind: 'kev' as const }] : []),
    ...(now.kevDue && isDueSoon(now.kevDue) && before.remindedDue !== now.kevDue
      ? [{ ...base, kind: 'kevDue' as const, due: now.kevDue }] : []),
  ];
}

function titleOf(entry: NewVulnEntry): string {
  if (entry.kind === 'kev') return t('vulnNotifyKev', { cve: entry.cve });
  if (entry.kind === 'kevDue') return t('vulnNotifyKevDue', { cve: entry.cve, date: entry.due ?? '' });
  return t('vulnNotifyRise', { cve: entry.cve, level: entry.level ?? '' });
}

async function checkOne(cve: string): Promise<void> {
  const now = await fetchVulnBrief(cve);
  if (!now) return;
  let changes: NewVulnEntry[] = [];
  // Compared inside the write: the user may have unfollowed it, or a push may have arrived, meanwhile.
  await updateWatchlist((list) => list.map((item) => {
    if (item.cve !== cve) return item;
    changes = changesOf(item, now);
    return {
      ...item, level: now.level, title: now.title || item.title, product: vulnProduct(now) || item.product, kev: now.kev, kevDue: now.kevDue,
      remindedDue: changes.some(({ kind }) => kind === 'kevDue') ? now.kevDue : item.remindedDue,
    };
  }));
  if (!changes.length) return;
  forgetVulnDetail(cve);
  const added = await addInboxEntries(changes);
  if (!added.length) return;
  await ensureUiLangHydrated();
  // One notification per CVE, even when it rose and entered KEV in the same hour.
  await showVulnNotification(titleOf(added[0]!), [added[0]!.product, added[0]!.title, ...added.slice(1).map(titleOf)].filter(Boolean).join('\n'), {
    cve, keep: added.some(({ kind, level }) => kind === 'level' && level === 3),
  });
}

export async function checkWatchlist(): Promise<void> {
  if (!(await getVulnPrefs()).enabled) return;
  for (const { cve } of await readWatchlist()) {
    try {
      await checkOne(cve);
    } catch (error) {
      if (!(error instanceof VulnError)) throw error;
      // The rest would fail the same way; the next hour tries again.
      if (error.code !== 'server') return;
    }
  }
}
