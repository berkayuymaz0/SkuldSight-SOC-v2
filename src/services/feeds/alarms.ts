// Haber feed'leri için chrome alarm kaydı ve otomatik yenileme bildirimleri.

import { localStorage } from '@/services/storage';
import { logBackgroundError } from '@/shared/log-background-error';

import { sanitizeFeedItems } from './news/storage';
import {
  countNewNewsItems,
  collectNewNewsSources,
  getNewsPayload,
  NEWS_CACHE_AT_KEY,
  NEWS_CACHE_KEY,
  NEWS_CACHE_TTL_MS,
  notifyNewNewsItems,
  type FeedPayload,
} from './rss';

export const NEWS_AUTO_REFRESH_ALARM = 'vtNewsAutoRefresh';
export const NEWS_AUTO_REFRESH_INTERVAL_MINUTES = 60;

// Haber feed'ini yeniler; alarm tetiklemesinde yeni öğe varsa bildirim gönderir.
export async function refreshNewsWithOptionalNotification(
  autoRefresh = false,
): Promise<FeedPayload> {
  if (!autoRefresh) {
    return getNewsPayload(true);
  }

  const prevItems = sanitizeFeedItems((await localStorage.getItem(NEWS_CACHE_KEY)) ?? []);
  const fetchedAt = Number(await localStorage.getItem(NEWS_CACHE_AT_KEY)) || 0;
  const isFresh =
    prevItems.length > 0 && fetchedAt > 0 && Date.now() - fetchedAt < NEWS_CACHE_TTL_MS;
  if (isFresh) {
    return { ok: true, items: prevItems, fetchedAt, cached: true };
  }

  const payload = await getNewsPayload(true);
  if (!payload || !payload.ok || payload.cached || prevItems.length === 0) {
    return payload;
  }
  const newCount = countNewNewsItems(prevItems, payload.items);
  const newSources = collectNewNewsSources(prevItems, payload.items);
  notifyNewNewsItems(newCount, newSources);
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
