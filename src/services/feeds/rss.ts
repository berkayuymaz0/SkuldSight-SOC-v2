// RSS haber feed'lerini çeker, parse eder ve önbelleğe yazar.

import { t } from '@/i18n';
import type { FeedItem, FeedPayload } from '@/core/schemas/feeds';
import { localStorage, storageSet } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import { APP_NAME, newsNotificationId, showNotification } from '@/services/notifications';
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
import { isCatalogFeedDocument, NEWS_MAX_ITEMS_PER_FEED, parseFeedItems } from './news/parse';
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
export { isCatalogFeedDocument, parseFeedItems, normalizeFeedLink } from './news/parse';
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

export type { FeedItem, FeedPayload } from '@/core/schemas/feeds';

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
  // A 200 login/challenge/error page is a provider failure, not an empty feed.
  if (!isCatalogFeedDocument(text)) {
    throw new Error(`[${source.name}] invalid RSS/Atom response`);
  }
  return parseFeedItems(text, source.url).map((item) => ({
    ...item,
    category: source.category,
  }));
}

/** Sıra korunarak en fazla `limit` iş aynı anda; sonuçlar Promise.allSettled biçiminde. */
export async function settleWithConcurrency<T, R>(
  inputs: readonly T[],
  limit: number,
  run: (input: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(inputs.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < inputs.length) {
      const index = next++;
      try {
        results[index] = { status: 'fulfilled', value: await run(inputs[index]!) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), inputs.length) }, worker));
  return results;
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
let newsFetchInFlight: { key: string; promise: Promise<FeedPayload> } | null = null;
let newsFetchGeneration = 0;
const sourceKey = (sources: NewsSourceDefinition[]) => sources.map(source => source.id).join('|');

async function fetchNewsFeedNowUncoalesced(sources: NewsSourceDefinition[], generation: number): Promise<FeedPayload> {
  const fetchedAt = Date.now();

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

  // Havuz: bir kaynak bitince sıradaki başlar. Önceki 3'lü dalgalar en yavaş
  // kaynağı (12 sn timeout) bekliyordu; tek yavaş host tüm dalgayı durduruyordu.
  const settled = await settleWithConcurrency(sources, NEWS_FEED_FETCH_CONCURRENCY, fetchSourceFeedItems);

  const merged: FeedItem[] = [];
  const errors: string[] = [];
  const failedSources: string[] = [];
  for (let i = 0; i < settled.length; i++) {
    const row = settled[i]!;
    const source = sources[i]!;
    if (row.status === 'fulfilled') {
      merged.push(...(row.value || []));
    } else {
      failedSources.push(source.name);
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
  // A refresh started for old preferences must not restore disabled sources.
  const currentSources = await getActiveNewsSources();
  if (generation !== newsFetchGeneration || sourceKey(currentSources) !== sourceKey(sources)) {
    // Detach our own promise before retrying: preferences can toggle back to the
    // same key during the next storage read, which must not coalesce to itself.
    if (generation === newsFetchGeneration) newsFetchInFlight = null;
    return getNewsPayload(false);
  }
  if (!items.length && errors.length) {
    throw new Error(errors[0] || 'No news items parsed from feeds');
  }
  await storageSet({
    [NEWS_CACHE_KEY]: items,
    [NEWS_CACHE_AT_KEY]: fetchedAt,
    [STORAGE_KEYS.newsFailedSources]: failedSources,
  });
  return {
    ok: true,
    items,
    fetchedAt,
    cached: false,
    warning,
    ...(failedSources.length ? { failedSources } : {}),
  };
}

// Tüm aktif haber feed'lerini paralel (sınırlı eşzamanlılıkla) çekip birleştirir ve önbelleğe yazar.
export async function fetchNewsFeedNow(): Promise<FeedPayload> {
  const sources = await getActiveNewsSources();
  const key = sourceKey(sources);
  if (newsFetchInFlight?.key === key) {
    return newsFetchInFlight.promise;
  }
  const promise = fetchNewsFeedNowUncoalesced(sources, ++newsFetchGeneration).finally(() => {
    if (newsFetchInFlight?.promise === promise) newsFetchInFlight = null;
  });
  newsFetchInFlight = { key, promise };
  return promise;
}

// Önbellekten haber listesini döndürür; TTL dolmuşsa veya forceRefresh ise yeniden çeker.
export async function getNewsPayload(forceRefresh = false): Promise<FeedPayload> {
  const enabledNames = new Set((await getActiveNewsSources()).map(source => source.name));
  const cache = (await readSanitizedNewsCache()).filter(item => enabledNames.has(item.source));
  const fetchedAt = Number(await localStorage.getItem(NEWS_CACHE_AT_KEY)) || 0;
  const isFresh =
    cache.length > 0 && fetchedAt > 0 && Date.now() - fetchedAt < NEWS_CACHE_TTL_MS;
  if (!forceRefresh && isFresh) {
    // The list is still incomplete while it comes from the cache.
    const failed = await localStorage.getItem(STORAGE_KEYS.newsFailedSources);
    const failedSources = (Array.isArray(failed) ? failed.map(String) : []).filter((name) => enabledNames.has(name));
    return { ok: true, items: cache, fetchedAt, cached: true, ...(failedSources.length ? { failedSources } : {}) };
  }
  try {
    const fresh = await fetchNewsFeedNow();
    // A successful empty response is authoritative; fallback is only for failures.
    return fresh;
  } catch (err) {
    const currentNames = new Set((await getActiveNewsSources()).map(source => source.name));
    const fallback = cache.filter(item => currentNames.has(item.source));
    if (fallback.length > 0) {
      logBackgroundError('feeds:getNewsPayload', err);
      return {
        ok: true,
        items: fallback,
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

// Yeni haberlerin başlıkları, listedeki sırayla (en yeni önce).
export function collectNewNewsTitles(prevItems: FeedItem[], nextItems: FeedItem[]): string[] {
  const seen = buildSeenKeyMap(prevItems, uniqueNewsKey);
  return nextItems
    .filter((item) => {
      const key = uniqueNewsKey(item);
      return key && !seen[key];
    })
    .map((item) => item.title.trim())
    .filter(Boolean);
}

// Yeni haber sayısı ve ilk başlıklar hakkında kullanıcıya chrome bildirimi gösterir.
export function notifyNewNewsItems(count: number, titles: string[]): void {
  if (!count || count < 1 || !isNotifyNewsEnabled()) {
    return;
  }
  void ensureUiLangHydrated()
    .then(() => {
      // The preference may only be known after hydration on a cold worker.
      if (!isNotifyNewsEnabled()) {
        return;
      }
      const shown = titles.slice(0, 2).map((title) => (title.length > 90 ? `${title.slice(0, 89)}…` : title));
      const heading = t(count === 1 ? 'notifyNewsCountOne' : 'notifyNewsCount', { count });
      void newsNotificationId().then((id) =>
        showNotification('news', `${APP_NAME} — ${heading}`, shown.join('\n') || t('tabNews'), { replaceId: id }));
    })
    .catch((err) => logBackgroundError('feeds:newsNotifyHydrate', err));
}
