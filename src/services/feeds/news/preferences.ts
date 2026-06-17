// News kaynak tercihlerini storage'dan okur/yazar.

import { localStorage } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import {
  defaultNewsSourcePrefs,
  sanitizeNewsSourcePrefs,
  type NewsSourcePrefs,
} from '@/shared/news-sources';

import { clearNewsCache } from './storage';

export type { NewsSourcePrefs } from '@/shared/news-sources';

export async function getNewsSourcePrefs(): Promise<NewsSourcePrefs> {
  const raw = await localStorage.getItem(STORAGE_KEYS.newsSourcePrefs);
  return sanitizeNewsSourcePrefs(raw);
}

export async function saveNewsSourcePrefs(prefs: NewsSourcePrefs): Promise<void> {
  const clean = sanitizeNewsSourcePrefs(prefs);
  await localStorage.setItem(STORAGE_KEYS.newsSourcePrefs, clean);
  await clearNewsCache();
}

export { defaultNewsSourcePrefs, sanitizeNewsSourcePrefs, resolveActiveNewsSources } from '@/shared/news-sources';
