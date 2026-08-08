// RSS haber feed'lerini çeker, parse eder ve önbelleğe yazar.

import { t } from '@/i18n';
import { localStorage } from '@/services/storage';
import type { FeedItem } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import { APP_NAME, showNotification } from '@/services/notifications';
import { isNotifyNewsEnabled, ensureUiLangHydrated } from '@/services/settings/uimode';
import { logBackgroundError } from '@/shared/log-background-error';
import {
  NEWS_SOURCE_CATALOG,
  feedSourceNameFromUrl,
  type NewsSourceCategory,
  type NewsSourceDefinition,
  type NewsSourcePrefs,
} from '@/shared/news-sources';

import { uniqueNewsKey } from '@/shared/news-key';

import { buildSeenKeyMap } from './cache';
import { fetchCatalogFeedText } from './news/fetch';
import { NEWS_MAX_ITEMS_PER_FEED, parseFeedItems } from './news/parse';
import { getNewsSourcePrefs, resolveActiveNewsSources } from './news/preferences';
import { readSanitizedNewsCache, sanitizeFeedItems } from './news/storage';
import {
  mapUsomItemsToFeedItems,
  USOM_NEWS_MAX_ITEMS,
  USOM_NEWS_SOURCE_NAME,
} from './news/usom-adapter';
import { fetchUsomIndexNow } from './news/usom-fetch';
import { newsSourceKind } from '@/shared/news-sources';

export {
  getNewsSourcePrefs,
  resolveActiveNewsSources,
  defaultNewsSourcePrefs,
  sanitizeNewsSourcePrefs,
} from './news/preferences';
export { NEWS_SOURCE_CATALOG, feedSourceNameFromUrl };
export { parseFeedItems, normalizeFeedLink } from './news/parse';
export type { NewsSourceDefinition, NewsSourcePrefs, NewsSourceCategory };

export const NEWS_CACHE_KEY = STORAGE_KEYS.newsCache;
export const NEWS_CACHE_AT_KEY = STORAGE_KEYS.newsFetchedAt;
export const NEWS_CACHE_TTL_MS = 10 * 60 * 1000;
/** Kaynak başına önbelleğe alınacak en fazla haber sayısı. */
export const NEWS_MAX_ITEMS_PER_SOURCE = NEWS_MAX_ITEMS_PER_FEED;
/** Birleşik önbellek üst sınırı. */
export const NEWS_MAX_ITEMS = 120;
/** Limit parallel RSS fetches to reduce connection pressure on slow hosts. */
export const NEWS_FEED_FETCH_CONCURRENCY = 3;

export interface FeedPayload {
  ok: boolean;
  items: FeedItem[];
  fetchedAt: number;
  cached: boolean;
  stale?: boolean;
  warning?: string;
}

export { uniqueNewsKey } from '@/shared/news-key';

/** Haber önbelleğini temizler. */
export { clearNewsCache } from './news/storage';

/** Aktif kullanıcı tercihlerine göre çekilecek kaynak listesini döndürür. */
export async function getActiveNewsSources(): Promise<NewsSourceDefinition[]> {
  const prefs = await getNewsSourcePrefs();
  return resolveActiveNewsSources(prefs);
}

/** FeedItem listesini tekilleştirir ve yayın tarihine göre sıralar. */
export function dedupeNewsItems(items: FeedItem[]): FeedItem[] {
  const seen: Record<string, boolean> = {};
  return items
    .filter((it) => {
      const key = uniqueNewsKey(it);
      if (!key || seen[key]) {
        return false;
      }
      seen[key] = true;
      return true;
    })
    .sort((a, b) => {
      const ta = Date.parse(a.pubDate || '') || 0;
      const tb = Date.parse(b.pubDate || '') || 0;
      return tb - ta;
    });
}

/** Her kaynaktan en güncel N haberi koruyarak birleşik listeyi oluşturur. */
export function mergeNewsFeedItems(
  items: FeedItem[],
  perSource = NEWS_MAX_ITEMS_PER_SOURCE,
  maxTotal = NEWS_MAX_ITEMS,
): FeedItem[] {
  const sorted = dedupeNewsItems(items);
  const perSourceCounts = new Map<string, number>();
  const merged: FeedItem[] = [];
  for (const item of sorted) {
    const source = String(item.source || 'News').trim() || 'News';
    const limit = source === USOM_NEWS_SOURCE_NAME ? USOM_NEWS_MAX_ITEMS : perSource;
    const count = perSourceCounts.get(source) ?? 0;
    if (count >= limit) {
      continue;
    }
    perSourceCounts.set(source, count + 1);
    merged.push(item);
    if (merged.length >= maxTotal) {
      break;
    }
  }
  return merged;
}

async function fetchSourceFeedItems(source: NewsSourceDefinition): Promise<FeedItem[]> {
  if (newsSourceKind(source) === 'usom') {
    const payload = await fetchUsomIndexNow();
    return mapUsomItemsToFeedItems(payload.items || []);
  }
  const text = await fetchCatalogFeedText(source);
  return parseFeedItems(text, source.url).map((item) => ({
    ...item,
    category: source.category,
  }));
}

function formatPartialFetchWarning(errors: string[]): string {
  if (errors.length === 0) {
    return '';
  }
  const shown = errors.slice(0, 2).join('; ');
  const more = errors.length > 2 ? ` (+${String(errors.length - 2)} more)` : '';
  return `Some feeds failed: ${shown}${more}`;
}

/** Aynı anda birden fazla force refresh'i tek network turuna indirger. */
let newsFetchInFlight: Promise<FeedPayload> | null = null;

async function fetchNewsFeedNowUncoalesced(): Promise<FeedPayload> {
  const sources = await getActiveNewsSources();
  const fetchedAt = Date.now();
  if (!sources.length) {
    await localStorage.setItem(NEWS_CACHE_KEY, []);
    await localStorage.setItem(NEWS_CACHE_AT_KEY, fetchedAt);
    return { ok: true, items: [], fetchedAt, cached: false, warning: '' };
  }

  const previousCache = await readSanitizedNewsCache();
  const previousBySource = new Map<string, FeedItem[]>();
  for (const item of previousCache) {
    const name = String(item.source || '').trim();
    if (!name) {
      continue;
    }
    const bucket = previousBySource.get(name);
    if (bucket) {
      bucket.push(item);
    } else {
      previousBySource.set(name, [item]);
    }
  }

  const settled: PromiseSettledResult<FeedItem[]>[] = [];
  for (let offset = 0; offset < sources.length; offset += NEWS_FEED_FETCH_CONCURRENCY) {
    const chunk = sources.slice(offset, offset + NEWS_FEED_FETCH_CONCURRENCY);
    const part = await Promise.allSettled(chunk.map((source) => fetchSourceFeedItems(source)));
    settled.push(...part);
  }

  const merged: FeedItem[] = [];
  const errors: string[] = [];
  for (let i = 0; i < settled.length; i++) {
    const row = settled[i]!;
    const source = sources[i]!;
    if (row.status === 'fulfilled') {
      merged.push(...(row.value || []));
    } else {
      errors.push(
        row.reason && row.reason.message
          ? String(row.reason.message)
          : `[${source.name}] feed failed`,
      );
      merged.push(...(previousBySource.get(source.name) ?? []));
    }
  }

  const items = sanitizeFeedItems(mergeNewsFeedItems(merged));
  const warning = formatPartialFetchWarning(errors);
  if (errors.length > 0) {
    logBackgroundError(
      'feeds:partialFetch',
      new Error(warning || `${errors.length} feed source(s) failed`),
    );
  }
  if (!items.length && errors.length) {
    throw new Error(errors[0] || 'No news items parsed from feeds');
  }
  if (items.length > 0) {
    await localStorage.setItem(NEWS_CACHE_KEY, items);
    await localStorage.setItem(NEWS_CACHE_AT_KEY, fetchedAt);
  }
  return {
    ok: true,
    items,
    fetchedAt,
    cached: false,
    warning,
  };
}

// Tüm aktif haber feed'lerini paralel (sınırlı eşzamanlılıkla) çekip birleştirir ve önbelleğe yazar.
export async function fetchNewsFeedNow(): Promise<FeedPayload> {
  if (newsFetchInFlight) {
    return newsFetchInFlight;
  }
  newsFetchInFlight = fetchNewsFeedNowUncoalesced().finally(() => {
    newsFetchInFlight = null;
  });
  return newsFetchInFlight;
}

// Önbellekten haber listesini döndürür; TTL dolmuşsa veya forceRefresh ise yeniden çeker.
export async function getNewsPayload(forceRefresh = false): Promise<FeedPayload> {
  const cache = await readSanitizedNewsCache();
  const fetchedAt = Number(await localStorage.getItem(NEWS_CACHE_AT_KEY)) || 0;
  const isFresh =
    cache.length > 0 && fetchedAt > 0 && Date.now() - fetchedAt < NEWS_CACHE_TTL_MS;
  if (!forceRefresh && isFresh) {
    return { ok: true, items: cache, fetchedAt, cached: true };
  }
  try {
    const fresh = await fetchNewsFeedNow();
    // fetchNewsFeedNowUncoalesced zaten sanitize eder — tekrar sanitize yok
    if (fresh.items && fresh.items.length > 0) {
      return fresh;
    }
    if (cache.length > 0) {
      return {
        ok: true,
        items: cache,
        fetchedAt,
        cached: true,
        stale: true,
        warning: fresh.warning || 'Feed refresh returned no items',
      };
    }
    return {
      ok: true,
      items: [],
      fetchedAt: Date.now(),
      cached: false,
      warning: fresh.warning || 'Feed refresh returned no items',
    };
  } catch (err) {
    if (cache.length > 0) {
      logBackgroundError('feeds:getNewsPayload', err);
      return {
        ok: true,
        items: cache,
        fetchedAt,
        cached: true,
        stale: true,
        warning: err instanceof Error ? err.message : 'Feed refresh failed',
      };
    }
    throw err;
  }
}

// Önceki haber listesine göre yeni gelen öğe sayısını hesaplar.
export function countNewNewsItems(prevItems: FeedItem[], nextItems: FeedItem[]): number {
  const seen = buildSeenKeyMap(prevItems, uniqueNewsKey);
  const next = Array.isArray(nextItems) ? nextItems : [];
  let count = 0;
  for (let i = 0; i < next.length; i++) {
    const key = uniqueNewsKey(next[i]);
    if (key && !seen[key]) {
      count++;
    }
  }
  return count;
}

// Yeni haber öğelerinin kaynak sitelerini benzersiz olarak toplar.
export function collectNewNewsSources(prevItems: FeedItem[], nextItems: FeedItem[]): string[] {
  const seen = buildSeenKeyMap(prevItems, uniqueNewsKey);
  const next = Array.isArray(nextItems) ? nextItems : [];
  const sources: Record<string, boolean> = {};
  for (let i = 0; i < next.length; i++) {
    const item = next[i]!;
    const key = uniqueNewsKey(item);
    if (!key || seen[key]) {
      continue;
    }
    const source = String(item.source || '').trim();
    if (!source) {
      continue;
    }
    sources[source] = true;
  }
  return Object.keys(sources).sort();
}

// Yeni haber sayısı ve kaynakları hakkında kullanıcıya chrome bildirimi gösterir.
export function notifyNewNewsItems(count: number, sourceNames: string[]): void {
  if (!count || count < 1 || !isNotifyNewsEnabled()) {
    return;
  }
  void ensureUiLangHydrated()
    .then(() => {
      let msg = t(count === 1 ? 'notifyNewsCountOne' : 'notifyNewsCount', { count });
      const list = Array.isArray(sourceNames) ? sourceNames : [];
      if (list.length > 0) {
        const shown = list.slice(0, 3).join(', ');
        const more = list.length > 3 ? ` +${String(list.length - 3)}` : '';
        msg += ` ${t('notifyNewsSourcesSuffix', { list: `${shown}${more}` })}`;
      }
      showNotification('news', `${APP_NAME} — ${t('tabNews')}`, msg);
    })
    .catch((err) => logBackgroundError('feeds:newsNotifyHydrate', err));
}
