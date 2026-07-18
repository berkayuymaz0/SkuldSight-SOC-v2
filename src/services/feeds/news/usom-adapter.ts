// USOM incident satırlarını News FeedItem şekline dönüştürür.

import type { FeedItem, UsomItem } from '@/services/storage';
import { NEWS_SUMMARY_MAX_CHARS } from '@/services/feeds/news/parse';
import { stripHtmlToPlainText, truncatePlainSummary } from '@/services/feeds/news/html-text';

export const USOM_NEWS_SOURCE_NAME = 'USOM';
export const USOM_NEWS_MAX_ITEMS = 20;
export const USOM_PORTAL_ORIGIN = 'https://siberguvenlik.gov.tr';

/** USOM açıklamasından HTML etiketlerini temizleyip kısaltır. */
export function stripUsomHtmlToSummary(raw: string, maxChars = NEWS_SUMMARY_MAX_CHARS): string {
  return truncatePlainSummary(stripHtmlToPlainText(raw), maxChars);
}

/** Haber dedupe için benzersiz https portal linki üretir. */
export function usomIncidentPublicUrl(item: Pick<UsomItem, 'id' | 'slug'>): string {
  const slug = String(item.slug || '').trim();
  if (slug) {
    return `${USOM_PORTAL_ORIGIN}/?incident=${encodeURIComponent(slug)}`;
  }
  const id = Number(item.id) || 0;
  if (id > 0) {
    return `${USOM_PORTAL_ORIGIN}/?incident=${encodeURIComponent(String(id))}`;
  }
  return `${USOM_PORTAL_ORIGIN}/`;
}

/** Tek USOM kaydını FeedItem'a çevirir. */
export function mapUsomItemToFeedItem(item: UsomItem): FeedItem | null {
  const title = String(item.title || '').trim();
  if (!title) {
    return null;
  }
  const link = usomIncidentPublicUrl(item);
  const summary = stripUsomHtmlToSummary(item.desc || '');
  return {
    title: title.slice(0, 300),
    link,
    pubDate: String(item.date || '').trim().slice(0, 120),
    source: USOM_NEWS_SOURCE_NAME,
    category: 'government',
    ...(summary ? { summary } : {}),
  };
}

/** USOM listesini News kartlarına map eder (üst sınırlı). */
export function mapUsomItemsToFeedItems(
  items: UsomItem[],
  maxItems = USOM_NEWS_MAX_ITEMS,
): FeedItem[] {
  const out: FeedItem[] = [];
  for (const row of items) {
    if (out.length >= maxItems) {
      break;
    }
    const mapped = mapUsomItemToFeedItem(row);
    if (mapped) {
      out.push(mapped);
    }
  }
  return out;
}
