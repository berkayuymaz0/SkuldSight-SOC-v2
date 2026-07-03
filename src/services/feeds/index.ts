// RSS haber ve USOM feed'lerini çeker, önbelleğe alır ve yeni içerik bildirimleri gönderir.

export { APP_NAME } from '@/services/notifications';
export { sleep } from '@/services/http-client';

export { NEWS_FETCH_TIMEOUT_MS, fetchTextWithTimeout, buildSeenKeyMap } from './cache';

export {
  NEWS_SOURCE_CATALOG,
  NEWS_CACHE_KEY,
  NEWS_CACHE_AT_KEY,
  NEWS_CACHE_TTL_MS,
  NEWS_MAX_ITEMS,
  NEWS_MAX_ITEMS_PER_SOURCE,
  NEWS_FEED_FETCH_CONCURRENCY,
  feedSourceNameFromUrl,
  normalizeFeedLink,
  parseFeedItems,
  getNewsPayload,
  getNewsSourcePrefs,
  saveNewsSourcePrefs,
  clearNewsCache,
  resolveActiveNewsSources,
  defaultNewsSourcePrefs,
  sanitizeNewsSourcePrefs,
  uniqueNewsKey,
  dedupeNewsItems,
  mergeNewsFeedItems,
  countNewNewsItems,
  collectNewNewsSources,
  notifyNewNewsItems,
} from './rss';
export type { NewsSourceDefinition, NewsSourcePrefs, NewsSourceCategory } from './rss';
export type { FeedPayload } from './rss';

export {
  USOM_INDEX_URL,
  USOM_API_BASE,
  USOM_CACHE_KEY,
  USOM_CACHE_AT_KEY,
  USOM_CACHE_TTL_MS,
  normalizeUsomItem,
  usomItemKey,
  fetchUsomIndexNow,
  getUsomPayload,
  fetchUsomDetail,
  countNewUsomItems,
  notifyNewUsomItems,
} from './usom';
export type { UsomPayload, UsomDetailQuery, UsomDetailResult } from './usom';

export {
  USOM_ADDRESS_INDEX_URL,
  USOM_ADDRESS_PORTAL_URL,
  normalizeUsomAddress,
  searchUsomAddresses,
  lookupUsomForIoc,
  mergeUsomIntoScanPayload,
  usomThreatFromCriticality,
} from './usom-address';
export type {
  UsomAddress,
  UsomAddressType,
  UsomAddressSearchQuery,
  UsomAddressSearchResult,
  UsomLookupResult,
} from './usom-address';

export {
  NEWS_AUTO_REFRESH_ALARM,
  USOM_AUTO_REFRESH_ALARM,
  refreshNewsWithOptionalNotification,
  refreshUsomWithOptionalNotification,
  ensureNewsAutoRefreshAlarm,
  ensureUsomAutoRefreshAlarm,
} from './alarms';
