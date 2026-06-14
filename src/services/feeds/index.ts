// RSS haber ve USOM feed'lerini çeker, önbelleğe alır ve yeni içerik bildirimleri gönderir.

export { APP_NAME } from '@/services/notifications';
export { sleep } from '@/services/http-client';

export { NEWS_FETCH_TIMEOUT_MS, fetchTextWithTimeout, buildSeenKeyMap } from './cache';

export {
  NEWS_FEED_URLS,
  NEWS_CACHE_KEY,
  NEWS_CACHE_AT_KEY,
  NEWS_CACHE_TTL_MS,
  NEWS_MAX_ITEMS,
  NEWS_FEED_FETCH_CONCURRENCY,
  feedSourceFromUrl,
  normalizeFeedLink,
  parseFeedItems,
  fetchNewsFeedNow,
  getNewsPayload,
  uniqueNewsKey,
  countNewNewsItems,
  collectNewNewsSources,
  notifyNewNewsItems,
} from './rss';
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
  NEWS_AUTO_REFRESH_ALARM,
  USOM_AUTO_REFRESH_ALARM,
  refreshNewsWithOptionalNotification,
  refreshUsomWithOptionalNotification,
  ensureNewsAutoRefreshAlarm,
  ensureUsomAutoRefreshAlarm,
} from './alarms';
