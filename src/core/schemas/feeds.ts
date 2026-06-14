// Haber ve USOM feed yanıtlarının Zod şemaları.

import { z } from 'zod';

export const feedItemSchema = z
  .object({
    title: z.string().optional(),
    link: z.string().optional(),
    pubDate: z.string().optional(),
    source: z.string().optional(),
    summary: z.string().optional(),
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

export const usomItemSchema = z
  .object({
    id: z.number().optional(),
    slug: z.string().optional(),
    title: z.string().optional(),
    desc: z.string().optional(),
    date: z.string().optional(),
    tags: z.array(z.string()).optional(),
  })
  .passthrough();

export const usomFeedResponseSchema = z.object({
  ok: z.boolean(),
  items: z.array(usomItemSchema).optional(),
  fetchedAt: z.number().optional(),
  cached: z.boolean().optional(),
  stale: z.boolean().optional(),
  warning: z.string().optional(),
  error: z.string().optional(),
});

export type FeedItem = z.infer<typeof feedItemSchema>;
export type NewsFeedResponse = z.infer<typeof newsFeedResponseSchema>;
export type UsomItem = z.infer<typeof usomItemSchema>;
export type UsomFeedResponse = z.infer<typeof usomFeedResponseSchema>;
