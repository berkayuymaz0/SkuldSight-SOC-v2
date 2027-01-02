// Gelen kutusu: bildirimle gelen değişiklikler ve araç çubuğu simgesindeki okunmamış sayısı.

import { STORAGE_KEYS } from '@/shared/storage-keys';
import type { VulnInboxEntry } from '@/shared/vulns';

import { getVulnPrefs, readList, updateList } from './store';

const MAX_ENTRIES = 100;
const MAX_AGE_MS = 30 * 86_400_000;
/** The same change reported again within a day (push and hourly check) is one entry. */
const SAME_CHANGE_MS = 86_400_000;
const BADGE_COLOR = '#b91c1c';

export type NewVulnEntry = Omit<VulnInboxEntry, 'id' | 'read'>;

export const readInbox = (): Promise<VulnInboxEntry[]> => readList<VulnInboxEntry>(STORAGE_KEYS.vulnInbox);

const isSameChange = (a: NewVulnEntry, b: NewVulnEntry): boolean =>
  a.cve === b.cve && a.kind === b.kind && (a.kind !== 'level' || a.level === b.level) && Math.abs(a.at - b.at) < SAME_CHANGE_MS;

/** Adds what is not listed yet and returns only that. */
export async function addInboxEntries(entries: NewVulnEntry[]): Promise<VulnInboxEntry[]> {
  const added: VulnInboxEntry[] = [];
  await updateList<VulnInboxEntry>(STORAGE_KEYS.vulnInbox, (list) => {
    for (const entry of entries) {
      if (![...list, ...added].some((known) => isSameChange(known, entry))) {
        added.push({ ...entry, id: crypto.randomUUID(), read: false });
      }
    }
    return [...added, ...list]
      .filter(({ at }) => Date.now() - at < MAX_AGE_MS)
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_ENTRIES);
  });
  await refreshVulnBadge();
  return added;
}

/** Without a CVE: everything. */
export async function markInboxRead(cve?: string): Promise<void> {
  await updateList<VulnInboxEntry>(STORAGE_KEYS.vulnInbox, (list) =>
    list.map((entry) => (cve === undefined || entry.cve === cve ? { ...entry, read: true } : entry)),
  );
  await refreshVulnBadge();
}

/** The browser forgets the badge when it closes, so this also runs at every worker start. */
export async function refreshVulnBadge(): Promise<void> {
  const unread = (await getVulnPrefs()).enabled ? (await readInbox()).filter(({ read }) => !read).length : 0;
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  await chrome.action.setBadgeText({ text: unread === 0 ? '' : unread > 99 ? '99+' : String(unread) });
}
