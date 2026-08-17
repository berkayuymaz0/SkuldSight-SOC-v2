// Haber ve feed yanıtlarının Zod şemaları — runtime FeedItem / FeedPayload ile aynı sözleşme.

import { z } from 'zod';

import { NEWS_SOURCE_CATEGORIES } from '@/shared/news-sources';

/** Kart özeti için düz metin üst sınırı (parse + Zod ortak). */
export const NEWS_SUMMARY_MAX_CHARS = 280;

export const feedItemSchema = z.object({
  title: z.string().trim().min(1),
  link: z.string().trim().min(1),
  pubDate: z.string().default(''),
  source: z.string().default(''),
  summary: z.string().max(NEWS_SUMMARY_MAX_CHARS).optional(),
  category: z.enum(NEWS_SOURCE_CATEGORIES).optional(),
});

export const newsFeedResponseSchema = z.object({
  ok: z.boolean(),
  items: z.array(feedItemSchema),
  fetchedAt: z.number(),
  cached: z.boolean(),
  stale: z.boolean().optional(),
  warning: z.string().optional(),
});

export type FeedItem = z.infer<typeof feedItemSchema>;
export type NewsFeedResponse = z.infer<typeof newsFeedResponseSchema>;
/** Servis ve popup haber yanıtı — `NewsFeedResponse` ile aynı sözleşme. */
export type FeedPayload = NewsFeedResponse;

/** GET_NEWS / REFRESH_NEWS yanıtını şemaya çeker; bozuk öğeleri atar. */
export function toNewsFeedResponse(raw: unknown): NewsFeedResponse {
  const parsed = newsFeedResponseSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const items = Array.isArray(src.items)
    ? src.items.flatMap((item) => {
        const row = feedItemSchema.safeParse(item);
        return row.success ? [row.data] : [];
      })
    : [];
  return {
    ok: src.ok !== false,
    items,
    fetchedAt:
      typeof src.fetchedAt === 'number' && Number.isFinite(src.fetchedAt) ? src.fetchedAt : 0,
    cached: src.cached === true,
    ...(src.stale === true ? { stale: true } : {}),
    ...(typeof src.warning === 'string' && src.warning ? { warning: src.warning } : {}),
  };
}
