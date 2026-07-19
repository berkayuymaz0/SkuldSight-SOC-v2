// Haber önbelleği storage yardımcıları.

import { feedItemSchema } from '@/core/schemas/feeds';
import { localStorage, type FeedItem } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import type { NewsSourceCategory } from '@/shared/news-sources';

/** Haber önbelleğini temizler. */
export async function clearNewsCache(): Promise<void> {
  await localStorage.setItem(STORAGE_KEYS.newsCache, []);
  await localStorage.setItem(STORAGE_KEYS.newsFetchedAt, 0);
}

/** Ham storage değerini `feedItemSchema` ile doğrular; geçersiz öğeleri atar. */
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
    const d = parsed.data;
    const row: FeedItem = {
      title: String(d.title ?? ''),
      link: String(d.link ?? ''),
      pubDate: String(d.pubDate ?? ''),
      source: String(d.source ?? ''),
    };
    if (d.summary != null) {
      row.summary = String(d.summary);
    }
    if (d.category != null) {
      row.category = d.category as NewsSourceCategory;
    }
    out.push(row);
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
