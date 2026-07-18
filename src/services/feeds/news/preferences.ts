// News kaynak tercihlerini storage'dan okur.

import { localStorage } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import {
  sanitizeNewsSourcePrefs,
  type NewsSourcePrefs,
} from '@/shared/news-sources';

export type { NewsSourcePrefs } from '@/shared/news-sources';

export async function getNewsSourcePrefs(): Promise<NewsSourcePrefs> {
  const raw = await localStorage.getItem(STORAGE_KEYS.newsSourcePrefs);
  return sanitizeNewsSourcePrefs(raw);
}

export { defaultNewsSourcePrefs, sanitizeNewsSourcePrefs, resolveActiveNewsSources } from '@/shared/news-sources';
