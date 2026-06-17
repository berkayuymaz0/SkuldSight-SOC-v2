// Haber ve USOM feed'leri için chrome alarm kaydı ve otomatik yenileme bildirimleri.

import { localStorage } from '@/services/storage';

import {
  countNewNewsItems,
  collectNewNewsSources,
  getNewsPayload,
  NEWS_CACHE_KEY,
  NEWS_CACHE_TTL_MS,
  notifyNewNewsItems,
  type FeedPayload,
} from './rss';
import {
  countNewUsomItems,
  getUsomPayload,
  USOM_CACHE_KEY,
  notifyNewUsomItems,
  type UsomPayload,
} from './usom';

export const NEWS_AUTO_REFRESH_ALARM = 'vtNewsAutoRefresh';
export const USOM_AUTO_REFRESH_ALARM = 'vtUsomAutoRefresh';

// Haber feed'ini yeniler; alarm tetiklemesinde yeni öğe varsa bildirim gönderir.
export async function refreshNewsWithOptionalNotification(
  autoRefresh = false,
): Promise<FeedPayload> {
  if (!autoRefresh) {
    return getNewsPayload(true);
  }
  const prevItems = (await localStorage.getItem(NEWS_CACHE_KEY)) ?? [];
  const payload = await getNewsPayload(true);
  if (!payload || !payload.ok || payload.cached || prevItems.length === 0) {
    return payload;
  }
  const newCount = countNewNewsItems(prevItems, payload.items);
  const newSources = collectNewNewsSources(prevItems, payload.items);
  notifyNewNewsItems(newCount, newSources);
  return payload;
}

// USOM indeksini yeniler; alarm tetiklemesinde yeni uyarı varsa bildirim gönderir.
export async function refreshUsomWithOptionalNotification(
  autoRefresh = false,
): Promise<UsomPayload> {
  if (!autoRefresh) {
    return getUsomPayload(true);
  }
  const prevItems = (await localStorage.getItem(USOM_CACHE_KEY)) ?? [];
  const payload = await getUsomPayload(true);
  if (!payload || !payload.ok || payload.cached || prevItems.length === 0) {
    return payload;
  }
  const newCount = countNewUsomItems(prevItems, payload.items);
  notifyNewUsomItems(newCount);
  return payload;
}

// 10 dakikada bir haber feed'ini otomatik yenilemek için chrome alarm'ı kaydeder.
export function ensureNewsAutoRefreshAlarm(): void {
  try {
    chrome.alarms.create(NEWS_AUTO_REFRESH_ALARM, {
      periodInMinutes: NEWS_CACHE_TTL_MS / 60_000,
    });
  } catch {
    // alarms may be unavailable in some contexts
  }
}

// 10 dakikada bir USOM indeksini otomatik yenilemek için chrome alarm'ı kaydeder.
export function ensureUsomAutoRefreshAlarm(): void {
  try {
    chrome.alarms.create(USOM_AUTO_REFRESH_ALARM, {
      periodInMinutes: 10,
    });
  } catch {
    // alarms may be unavailable in some contexts
  }
}
