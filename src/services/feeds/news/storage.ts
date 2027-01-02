// Haber önbelleği storage yardımcıları.

import { feedItemSchema, type FeedItem } from '@/core/schemas/feeds';
import { localStorage } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';

/** Haber önbelleğini temizler. */
export async function clearNewsCache(): Promise<void> {
  await localStorage.setItem(STORAGE_KEYS.newsCache, []);
  await localStorage.setItem(STORAGE_KEYS.newsFetchedAt, 0);
  await localStorage.setItem(STORAGE_KEYS.newsFailedSources, []);
}

/** Ham storage değerini `feedItemSchema` ile doğrular; boş title/link ve geçersiz öğeleri atar. */
export function sanitizeFeedItems(raw: unknown): FeedItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: FeedItem[] = [];
  for (const item of raw) {
    const parsed = feedItemSchema.safeParse(item);
    if (!parsed.success) {
      continue;
    }
    out.push(parsed.data);
  }
  return out;
}

/**
 * Önbellekten öğeleri okur; dizi değilse veya tüm öğeler bozuksa cache temizler.
 */
export async function readSanitizedNewsCache(): Promise<FeedItem[]> {
  const raw = await localStorage.getItem(STORAGE_KEYS.newsCache);
  if (raw == null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    await clearNewsCache();
    return [];
  }
  const items = sanitizeFeedItems(raw);
  if (raw.length > 0 && items.length === 0) {
    await clearNewsCache();
    return [];
  }
  return items;
}
