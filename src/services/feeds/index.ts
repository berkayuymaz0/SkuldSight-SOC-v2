// Haber feed public API — background alarm / message handler tüketicileri.

export { getNewsPayload } from './rss';
export type { FeedItem, FeedPayload } from './rss';

export {
  NEWS_AUTO_REFRESH_ALARM,
  NEWS_AUTO_REFRESH_INTERVAL_MINUTES,
  NEWS_NOTIFY_MIN_INTERVAL_MS,
  refreshNewsWithOptionalNotification,
  ensureNewsAutoRefreshAlarm,
} from './alarms';
