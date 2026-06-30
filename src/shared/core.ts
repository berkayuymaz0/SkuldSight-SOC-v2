// API anahtarı süresi, istek hız sınırı, storage anahtarları ve IoC giriş normalizasyonu.

export const DEFAULT_RATE_INTERVAL_SEC = 16;
export const MIN_RATE_INTERVAL_SEC = 15;
export const MAX_RATE_INTERVAL_SEC = 20;
export const API_KEY_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export const STORAGE_KEYS = {
  contextScanResult: 'vtContextScanResult',
  scanPreset: 'vtScanPreset',
  scanPresets: 'vtScanPresets',
  copySummaryFields: 'vtCopySummaryFields',
  newsReadMap: 'vtNewsReadMap',
  newsCache: 'vtNewsCache',
  newsFetchedAt: 'vtNewsFetchedAt',
  newsSourcePrefs: 'vtNewsSourcePrefs',
  usomCache: 'vtUsomCache',
  usomFetchedAt: 'vtUsomFetchedAt',
  popupActiveTab: 'vtPopupActiveTab',
  analytics: 'vtAnalytics',
  uiMode: 'vtUiMode',
  scanFullUrls: 'vtScanFullUrls',
  heimdallEnabled: 'vtHeimdallEnabled',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

// Kayıtlı VirusTotal API anahtarının 14 günlük yenileme uyarısı için süresi dolmuş mu kontrol eder.
export function isApiKeyExpired(savedAt: unknown): boolean {
  const ts = Number(savedAt);
  if (!isFinite(ts) || ts <= 0) {
    return false;
  }
  return Date.now() - ts > API_KEY_TTL_MS;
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
  s = s.replace(/\bhxxps:\/\//gi, 'https://');
  s = s.replace(/\bhxxp:\/\//gi, 'http://');
  s = s.replace(/\[\.\]/g, '.');
  s = s.trim();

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
