// Haber feed'leri için chrome alarm kaydı ve otomatik yenileme bildirimleri.

import { localStorage } from '@/services/storage';
import { logBackgroundError } from '@/shared/log-background-error';
import { STORAGE_KEYS } from '@/shared/storage-keys';

import { sanitizeFeedItems } from './news/storage';
import {
  countNewNewsItems,
  collectNewNewsSources,
  getNewsPayload,
  NEWS_CACHE_AT_KEY,
  NEWS_CACHE_KEY,
  notifyNewNewsItems,
  type FeedPayload,
} from './rss';

export const NEWS_AUTO_REFRESH_ALARM = 'vtNewsAutoRefresh';
/** Automatic news refresh + notification cadence (Chrome alarms minimum granularity: minutes). */
export const NEWS_AUTO_REFRESH_INTERVAL_MINUTES = 60;
export const NEWS_NOTIFY_MIN_INTERVAL_MS =
  NEWS_AUTO_REFRESH_INTERVAL_MINUTES * 60 * 1000;
/**
 * Alarm tikleri tam periyotla gelir ama fetchedAt / son bildirim damgası tikten
 * birkaç ms SONRA yazılır; tam periyotla karşılaştırınca her ikinci tik "taze"
 * sayılıp atlanıyordu (fiilen 2 saatte bir yenileme + bildirim). Pay bunu yutar.
 */
export const NEWS_AUTO_REFRESH_SLACK_MS = 5 * 60 * 1000;
const AUTO_WINDOW_MS = NEWS_NOTIFY_MIN_INTERVAL_MS - NEWS_AUTO_REFRESH_SLACK_MS;
/** Last chrome news notification timestamp (ms) — SoT: STORAGE_KEYS.newsLastNotifyAt. */
export const NEWS_LAST_NOTIFY_AT_KEY = STORAGE_KEYS.newsLastNotifyAt;

async function notifyNewNewsItemsHourly(
  count: number,
  sourceNames: string[],
): Promise<void> {
  if (!count || count < 1) {
    return;
  }
  // Serialize check→stamp→notify so parallel autoRefresh ticks cannot double-fire.
  const { enqueueLocalDataWrite } = await import('@/services/analytics');
  await enqueueLocalDataWrite(async () => {
    const lastAt = Number(await localStorage.getItem(NEWS_LAST_NOTIFY_AT_KEY)) || 0;
    if (lastAt > 0 && Date.now() - lastAt < AUTO_WINDOW_MS) {
      return;
    }
    await localStorage.setItem(NEWS_LAST_NOTIFY_AT_KEY, Date.now());
    notifyNewNewsItems(count, sourceNames);
  });
}

// Haber feed'ini yeniler; alarm tetiklemesinde yeni öğe varsa saatte en fazla bir bildirim gönderir.
export async function refreshNewsWithOptionalNotification(
  autoRefresh = false,
): Promise<FeedPayload> {
  if (!autoRefresh) {
    return getNewsPayload(true);
  }

  const prevItems = sanitizeFeedItems((await localStorage.getItem(NEWS_CACHE_KEY)) ?? []);
  const fetchedAt = Number(await localStorage.getItem(NEWS_CACHE_AT_KEY)) || 0;
  // Auto path uses the hourly cadence (not the shorter manual-cache TTL), minus slack.
  const isFresh =
    prevItems.length > 0 &&
    fetchedAt > 0 &&
    Date.now() - fetchedAt < AUTO_WINDOW_MS;
  if (isFresh) {
    return { ok: true, items: prevItems, fetchedAt, cached: true };
  }

  const payload = await getNewsPayload(true);
  if (!payload || !payload.ok || payload.cached || prevItems.length === 0) {
    return payload;
  }
  const newCount = countNewNewsItems(prevItems, payload.items);
  const newSources = collectNewNewsSources(prevItems, payload.items);
  await notifyNewNewsItemsHourly(newCount, newSources);
  return payload;
}

// Saatte bir haber feed'ini otomatik yenilemek için chrome alarm'ı kaydeder.
export async function ensureNewsAutoRefreshAlarm(): Promise<void> {
  try {
    const existing = await chrome.alarms.get(NEWS_AUTO_REFRESH_ALARM);
    // Recreating an alarm on every MV3 wake postpones its next scheduled tick.
    if (existing?.periodInMinutes === NEWS_AUTO_REFRESH_INTERVAL_MINUTES) return;
    await chrome.alarms.create(NEWS_AUTO_REFRESH_ALARM, {
      periodInMinutes: NEWS_AUTO_REFRESH_INTERVAL_MINUTES,
    });
  } catch (err) {
    logBackgroundError('alarms:ensureNews', err);
  }
}
