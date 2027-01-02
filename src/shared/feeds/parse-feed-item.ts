// Chrome-free feed item parse for UI/shared (wraps core Zod; ui must not value-import core/schemas).

import { feedItemSchema, type FeedItem } from '@/core/schemas/feeds';

export type { FeedItem };

/** Safe-parse a single news/feed cache row. */
export function parseFeedItem(raw: unknown): FeedItem | null {
  const parsed = feedItemSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
