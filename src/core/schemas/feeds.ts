// Haber ve feed yanıtlarının Zod şemaları.

import { z } from 'zod';

export const feedItemSchema = z
  .object({
    title: z.string().optional(),
    link: z.string().optional(),
    pubDate: z.string().optional(),
    source: z.string().optional(),
    summary: z.string().max(300).optional(),
    category: z.enum(['general', 'vendor', 'research', 'government']).optional(),
  })
  .passthrough();

export const newsFeedResponseSchema = z.object({
  ok: z.boolean(),
  items: z.array(feedItemSchema).optional(),
  fetchedAt: z.number().optional(),
  cached: z.boolean().optional(),
  stale: z.boolean().optional(),
  warning: z.string().optional(),
  error: z.string().optional(),
});

export type FeedItem = z.infer<typeof feedItemSchema>;
export type NewsFeedResponse = z.infer<typeof newsFeedResponseSchema>;
