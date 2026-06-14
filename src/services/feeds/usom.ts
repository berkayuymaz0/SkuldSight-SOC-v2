// USOM olay indeksi ve detay API'sini çeker, normalize eder ve önbelleğe yazar.

import { localStorage } from '@/services/storage';
import type { UsomItem } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import { APP_NAME, showNotification } from '@/services/notifications';
import { isNotifyNewsEnabled } from '@/services/settings-uimode';

import { usomItemKey } from '@/shared/feeds/usom-key';

import { fetchTextWithTimeout, NEWS_FETCH_TIMEOUT_MS } from './cache';

export { usomItemKey };

export const USOM_INDEX_URL = 'https://siberguvenlik.gov.tr/api/incident/index';
export const USOM_API_BASE = 'https://siberguvenlik.gov.tr/api/incident/';
export const USOM_CACHE_KEY = STORAGE_KEYS.usomCache;
export const USOM_CACHE_AT_KEY = STORAGE_KEYS.usomFetchedAt;
export const USOM_CACHE_TTL_MS = 10 * 60 * 1000;

const USOM_DESC_MAX_LEN = 50_000;
const USOM_SLUG_MAX_LEN = 120;
const USOM_SLUG_RE = /^[a-zA-Z0-9._-]+$/;

export interface UsomPayload {
  ok: boolean;
  items: UsomItem[];
  fetchedAt: number;
  cached: boolean;
  stale?: boolean;
  warning?: string;
}

export interface UsomDetailQuery {
  id?: number | string;
  slug?: string;
}

export interface UsomDetailResult {
  ok: boolean;
  item?: UsomItem;
  source?: string;
  error?: string;
}

// USOM API'den gelen etiket alanını JSON veya ayraçlı metin olarak parse eder.
function parseUsomTags(raw: unknown): string[] {
  const text = String(raw ?? '').trim();
  if (!text) {
    return [];
  }
  try {
    const arr = JSON.parse(text);
    if (Array.isArray(arr)) {
      return arr.map((v) => String(v || '').trim()).filter(Boolean);
    }
  } catch {
    // fall through to delimiter split
  }
  return text
    .replace(/[{}[\]"]/g, '')
    .split(/[;,]/)
    .map((v) => String(v || '').trim())
    .filter(Boolean);
}

// USOM API satırını güvenli sınırlarla UsomItem struct'ına dönüştürür.
export function normalizeUsomItem(row: unknown): UsomItem | null {
  if (!row || typeof row !== 'object') {
    return null;
  }
  const src = row as Record<string, unknown>;
  const rawSlug = src.slug ? String(src.slug).trim() : '';
  const slug =
    rawSlug && rawSlug.length <= USOM_SLUG_MAX_LEN && USOM_SLUG_RE.test(rawSlug)
      ? rawSlug
      : '';
  return {
    id: Number(src.id) || 0,
    slug,
    title: src.title ? String(src.title).trim().slice(0, 400) : '',
    desc: src.desc ? String(src.desc).slice(0, USOM_DESC_MAX_LEN) : '',
    date: src.date ? String(src.date).trim() : '',
    language: src.language ? String(src.language).trim() : '',
    active: src.active !== false,
    tags: parseUsomTags(src.tags),
  };
}

// USOM olay indeksini çeker, normalize eder ve önbelleğe yazar.
export async function fetchUsomIndexNow(): Promise<UsomPayload> {
  const text = await fetchTextWithTimeout(USOM_INDEX_URL, NEWS_FETCH_TIMEOUT_MS);
  let json: { models?: unknown[] } | null = null;
  try {
    json = JSON.parse(text) as { models?: unknown[] };
  } catch {
    throw new Error('USOM index returned invalid JSON');
  }
  const list = Array.isArray(json?.models) ? json.models : [];
  const items = list
    .map(normalizeUsomItem)
    .filter((x): x is UsomItem => !!x && !!x.title)
    .slice(0, 60);
  const fetchedAt = Date.now();
  await localStorage.setItem(USOM_CACHE_KEY, items);
  await localStorage.setItem(USOM_CACHE_AT_KEY, fetchedAt);
  return {
    ok: true,
    items,
    fetchedAt,
    cached: false,
  };
}

// Önbellekten USOM listesini döndürür; TTL dolmuşsa veya forceRefresh ise yeniden çeker.
export async function getUsomPayload(forceRefresh = false): Promise<UsomPayload> {
  const cache = (await localStorage.getItem(USOM_CACHE_KEY)) ?? [];
  const fetchedAt = Number(await localStorage.getItem(USOM_CACHE_AT_KEY)) || 0;
  const isFresh =
    cache.length > 0 && fetchedAt > 0 && Date.now() - fetchedAt < USOM_CACHE_TTL_MS;
  if (!forceRefresh && isFresh) {
    return { ok: true, items: cache, fetchedAt, cached: true };
  }
  try {
    return await fetchUsomIndexNow();
  } catch (err) {
    if (cache.length > 0) {
      return {
        ok: true,
        items: cache,
        fetchedAt,
        cached: true,
        stale: true,
        warning: err instanceof Error ? err.message : 'USOM refresh failed',
      };
    }
    throw err;
  }
}

// USOM detay API yanıtından tek model kaydını çıkarır (farklı yanıt şemalarını destekler).
function pickUsomDetailModel(raw: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!raw) {
    return null;
  }
  if (raw.model && typeof raw.model === 'object') {
    return raw.model as Record<string, unknown>;
  }
  if (Array.isArray(raw.models) && raw.models[0]) {
    return raw.models[0] as Record<string, unknown>;
  }
  if (raw.data && typeof raw.data === 'object') {
    return raw.data as Record<string, unknown>;
  }
  if (raw.id || raw.title || raw.desc) {
    return raw;
  }
  return null;
}

// USOM olay detayını id veya slug ile birden fazla aday endpoint üzerinden çeker.
export async function fetchUsomDetail(query: UsomDetailQuery): Promise<UsomDetailResult> {
  const id = Number(query?.id) || 0;
  const slug = query?.slug ? String(query.slug).trim() : '';
  const candidates: string[] = [];
  if (id > 0) {
    candidates.push(`${USOM_API_BASE}view?id=${encodeURIComponent(String(id))}`);
    candidates.push(`${USOM_API_BASE}detail?id=${encodeURIComponent(String(id))}`);
    candidates.push(`${USOM_API_BASE}index?id=${encodeURIComponent(String(id))}`);
    candidates.push(`${USOM_API_BASE}${id}`);
  }
  if (slug) {
    candidates.push(`${USOM_API_BASE}view?slug=${encodeURIComponent(slug)}`);
    candidates.push(`${USOM_API_BASE}detail?slug=${encodeURIComponent(slug)}`);
    candidates.push(`${USOM_API_BASE}${slug}`);
  }
  for (let i = 0; i < candidates.length; i++) {
    const url = candidates[i]!;
    try {
      const text = await fetchTextWithTimeout(url, NEWS_FETCH_TIMEOUT_MS);
      const json = JSON.parse(text) as Record<string, unknown>;
      const model = pickUsomDetailModel(json);
      if (model) {
        const normalized = normalizeUsomItem(model);
        if (normalized) {
          return { ok: true, item: normalized, source: url };
        }
      }
    } catch {
      // try next candidate URL
    }
  }
  return { ok: false, error: 'USOM detail endpoint failed' };
}

// Önceki USOM listesine göre yeni gelen uyarı sayısını hesaplar.
export function countNewUsomItems(prevItems: UsomItem[], nextItems: UsomItem[]): number {
  const seen: Record<string, boolean> = {};
  const prev = Array.isArray(prevItems) ? prevItems : [];
  const next = Array.isArray(nextItems) ? nextItems : [];
  for (let i = 0; i < prev.length; i++) {
    const key = usomItemKey(prev[i]);
    if (key) {
      seen[key] = true;
    }
  }
  let count = 0;
  for (let i = 0; i < next.length; i++) {
    const key = usomItemKey(next[i]);
    if (key && !seen[key]) {
      count++;
    }
  }
  return count;
}

// Yeni USOM uyarıları hakkında kullanıcıya chrome bildirimi gösterir.
export function notifyNewUsomItems(count: number): void {
  if (!count || count < 1 || !isNotifyNewsEnabled()) {
    return;
  }
  const msg =
    count === 1
      ? '1 new USOM alert is available.'
      : `${String(count)} new USOM alerts are available.`;
  showNotification('usom', `${APP_NAME} — USOM`, msg);
}
