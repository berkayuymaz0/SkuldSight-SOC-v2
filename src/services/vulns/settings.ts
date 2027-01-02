// Heimdal'ı açma, kapatma ve arayüzün gördüğü durum.

import { storageSet } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { readVulnPrefs, type VulnPrefs, type VulnState } from '@/shared/vulns';

import { readInbox, refreshVulnBadge } from './inbox';
import { getPushStatus, syncVulnPush } from './push';
import { getVulnPrefs } from './store';
import { ensureVulnWatchAlarm, readWatchlist } from './watch';

export async function getVulnState(): Promise<VulnState> {
  const [prefs, push, inbox, watch] = await Promise.all([getVulnPrefs(), getPushStatus(), readInbox(), readWatchlist()]);
  return { prefs, push, inbox, watch };
}

/** Also the retry after a failed subscription: call it again with the same choices. */
export async function setVulnPrefs(prefs: VulnPrefs): Promise<VulnState> {
  await storageSet({ [STORAGE_KEYS.vulnPrefs]: readVulnPrefs(prefs) });
  await syncVulnPush();
  await ensureVulnWatchAlarm();
  await refreshVulnBadge();
  return getVulnState();
}
