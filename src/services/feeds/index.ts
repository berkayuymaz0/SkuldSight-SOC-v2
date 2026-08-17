// Haber feed public API — background alarm / message handler tüketicileri.

export { getNewsPayload } from './rss';
export type { FeedItem, FeedPayload } from './rss';

export {
  NEWS_AUTO_REFRESH_ALARM,
  refreshNewsWithOptionalNotification,
  ensureNewsAutoRefreshAlarm,
} from './alarms';
