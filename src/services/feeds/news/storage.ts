// Haber önbelleği storage yardımcıları.

import { localStorage } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';

/** Haber önbelleğini temizler. */
export async function clearNewsCache(): Promise<void> {
  await localStorage.setItem(STORAGE_KEYS.newsCache, []);
  await localStorage.setItem(STORAGE_KEYS.newsFetchedAt, 0);
}
