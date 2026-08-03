// API anahtarı süresi, istek hız sınırı, storage anahtarları ve IoC giriş normalizasyonu.

import { applyPasteDefang } from '@/core/ioc/normalize';

export const DEFAULT_RATE_INTERVAL_SEC = 16;
export const MIN_RATE_INTERVAL_SEC = 15;
export const MAX_RATE_INTERVAL_SEC = 20;

/** Allowed API-key retention periods (days) selectable in Options → General. */
export const API_KEY_TTL_DAY_CHOICES = [7, 14, 30, 60, 90] as const;
export type ApiKeyTtlDays = (typeof API_KEY_TTL_DAY_CHOICES)[number];
export const DEFAULT_API_KEY_TTL_DAYS: ApiKeyTtlDays = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function apiKeyTtlMs(days: number): number {
  return days * MS_PER_DAY;
}

/** Default TTL ms (14 days) — prefer `apiKeyTtlMs(normalizeApiKeyTtlDays(...))` when user preference is available. */
export const API_KEY_TTL_MS = apiKeyTtlMs(DEFAULT_API_KEY_TTL_DAYS);

/** Clamp raw storage / form values to an allowed day choice; invalid → 14. */
export function normalizeApiKeyTtlDays(raw: unknown): ApiKeyTtlDays {
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return DEFAULT_API_KEY_TTL_DAYS;
  }
  const rounded = Math.round(n);
  return (API_KEY_TTL_DAY_CHOICES as readonly number[]).includes(rounded)
    ? (rounded as ApiKeyTtlDays)
    : DEFAULT_API_KEY_TTL_DAYS;
}

/** @deprecated Import from `@/shared/storage-keys` — re-export for compat. */
export { STORAGE_KEYS, type StorageKey } from '@/shared/storage-keys';

// Kayıtlı API anahtarının TTL süresi dolmuş mu kontrol eder (`ttlMs` yoksa varsayılan 14 gün).
export function isApiKeyExpired(
  savedAt: unknown,
  ttlMs: number = API_KEY_TTL_MS,
): boolean {
  const ts = Number(savedAt);
  if (!isFinite(ts) || ts <= 0) {
    return false;
  }
  const ttl = Number(ttlMs);
  const effectiveTtl = Number.isFinite(ttl) && ttl > 0 ? ttl : API_KEY_TTL_MS;
  return Date.now() - ts > effectiveTtl;
}

// Kullanıcı tanımlı istek aralığını VT kota kurallarına uygun 15–20 sn aralığına sıkıştırır.
export function clampRateSec(sec: unknown): number {
  const n = Number(sec);
  if (!isFinite(n)) {
    return DEFAULT_RATE_INTERVAL_SEC;
  }
  return Math.min(MAX_RATE_INTERVAL_SEC, Math.max(MIN_RATE_INTERVAL_SEC, Math.round(n)));
}

// SOC'tan yapıştırılan defang, tırnak ve hatalı birleşik domain gürültüsünü temizler.
export function normalizeIocInput(raw: unknown): string {
  let s = String(raw ?? '').trim();
  if (!s) {
    return s;
  }
  s = s.replace(/\uFEFF/g, '');
  let guard = 0;
  while (guard++ < 8) {
    let changed = false;
    const first = s.charCodeAt(0);
    const last = s.charCodeAt(s.length - 1);
    if (
      s.length >= 3 &&
      (first === 98 || first === 66) &&
      (s.charAt(1) === "'" || s.charAt(1) === '"')
    ) {
      const q = s.charAt(1);
      if (last === q.charCodeAt(0) && s.length > 3) {
        s = s.slice(2, -1).trim();
        changed = true;
      }
    }
    if (
      !changed &&
      s.length >= 2 &&
      ((first === 34 && last === 34) || (first === 39 && last === 39))
    ) {
      s = s.slice(1, -1).trim();
      changed = true;
    }
    if (!changed) {
      break;
    }
  }
  s = applyPasteDefang(s).trim();

  const vtGlue = /^(.+)\.(com|net|org)vt$/i;
  const glued = vtGlue.exec(s.toLowerCase());
  if (glued) {
    s = glued[1] + '.' + glued[2]!.toLowerCase();
  }

  return s.trim();
}

// Günlük tarama istatistiklerini gruplamak için YYYY-MM-DD anahtarı üretir.
export function dayKeyFromTs(ts: unknown): string {
  const d = new Date(Number(ts) || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}
