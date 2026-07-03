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

export const usomAddressSchema = z
  .object({
    id: z.number().optional(),
    url: z.string().optional(),
    type: z.string().optional(),
    desc: z.string().optional(),
    source: z.string().optional(),
    date: z.string().optional(),
    criticality_level: z.number().nullable().optional(),
    connectiontype: z.string().optional(),
  })
  .passthrough();

export const usomAddressSearchPayloadSchema = z.object({
  q: z.string().optional(),
  type: z.enum(['domain', 'url', 'ip', 'ip6', 'ip6net', '']).optional(),
  criticality: z.number().optional(),
  page: z.number().optional(),
});

export const usomAddressSearchResponseSchema = z.object({
  ok: z.boolean(),
  models: z.array(usomAddressSchema).optional(),
  totalCount: z.number().optional(),
  page: z.number().optional(),
  pageCount: z.number().optional(),
  error: z.string().optional(),
});

export type FeedItem = z.infer<typeof feedItemSchema>;
export type NewsFeedResponse = z.infer<typeof newsFeedResponseSchema>;
export type UsomItem = z.infer<typeof usomItemSchema>;
export type UsomFeedResponse = z.infer<typeof usomFeedResponseSchema>;
export type UsomAddress = z.infer<typeof usomAddressSchema>;
export type UsomAddressSearchPayload = z.infer<typeof usomAddressSearchPayloadSchema>;
export type UsomAddressSearchResponse = z.infer<typeof usomAddressSearchResponseSchema>;
