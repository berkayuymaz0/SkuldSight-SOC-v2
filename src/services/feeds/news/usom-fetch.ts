// USOM incident indeksi — News katalog kaynağı (`kind: usom`) için JSON çekimi.

import type { UsomItem } from '@/services/storage';
import { integrationRequest } from '@/services/http-client';
import { USOM_DESC_MAX_LEN } from '@/shared/feeds/usom-address';
import { NEWS_FETCH_TIMEOUT_MS } from '@/shared/feeds/timeouts';
import { USOM_INDEX_URL } from '@/shared/news-sources';

const USOM_SLUG_MAX_LEN = 120;
const USOM_SLUG_RE = /^[a-zA-Z0-9._-]+$/;
/** News merge öncesi ham indeks üst sınırı. */
export const USOM_INDEX_FETCH_MAX = 60;

export { USOM_INDEX_URL };

/** Tek sayfa, sınırlı kayıt — tam indeks yerine API'den yalnızca gerekli dilimi ister. */
export function buildUsomIndexFetchUrl(maxItems = USOM_INDEX_FETCH_MAX): string {
  const url = new URL(USOM_INDEX_URL);
  url.searchParams.set('page', '1');
  url.searchParams.set('per-page', String(Math.max(1, maxItems)));
  return url.toString();
}

/** USOM API'den gelen etiket alanını JSON veya ayraçlı metin olarak parse eder. */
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
    // fall through
  }
  return text
    .replace(/[{}[\]"]/g, '')
    .split(/[;,]/)
    .map((v) => String(v || '').trim())
    .filter(Boolean);
}

/** USOM API satırını güvenli sınırlarla UsomItem struct'ına dönüştürür. */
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

export interface UsomIndexFetchResult {
  ok: true;
  items: UsomItem[];
  fetchedAt: number;
}

/** Incident indeksini çeker ve normalize eder (rate limit + retry entegrasyon kuyruğu üzerinden). */
export async function fetchUsomIndexNow(): Promise<UsomIndexFetchResult> {
  const { ok, status, text } = await integrationRequest({
    id: 'usom',
    url: buildUsomIndexFetchUrl(),
    method: 'GET',
    responseType: 'text',
    timeoutMs: NEWS_FETCH_TIMEOUT_MS,
  });
  if (!ok) {
    throw new Error(`USOM index HTTP ${status}`);
  }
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
    .slice(0, USOM_INDEX_FETCH_MAX);
  return {
    ok: true,
    items,
    fetchedAt: Date.now(),
  };
}
