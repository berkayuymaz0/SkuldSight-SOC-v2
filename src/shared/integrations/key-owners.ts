// The five saved API keys, by the vault id that owns each one.

import type { VaultIntegrationId } from './catalog';

export const KEY_OWNERS: ReadonlyArray<{ id: VaultIntegrationId; tab: string; nameKey: string }> = [
  { id: 'vt', tab: 'vt', nameKey: 'optTabVt' },
  { id: 'abuse', tab: 'abuse', nameKey: 'optTabAbuse' },
  { id: 'urlscan', tab: 'urlscan', nameKey: 'optTabUrlscan' },
  // One key for ThreatFox, URLhaus and MalwareBazaar.
  { id: 'threatfox', tab: 'abusech', nameKey: 'optTabAbusech' },
  { id: 'otx', tab: 'otx', nameKey: 'optTabOtx' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
export const KEY_EXPIRY_WARNING_DAYS = 3;

/** Whole days left, rounded up: 1 on the last day. */
export function keyDaysLeft(expiresAt: number, now = Date.now()): number {
  return Math.max(1, Math.ceil((expiresAt - now) / DAY_MS));
}
