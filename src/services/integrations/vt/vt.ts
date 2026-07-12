// VirusTotal v3 API istemcisi: anahtar yönetimi, kota, analiz poll ve throttle'lı fetch.

import {
  httpClient,
  integrationFetchWithRetry,
  sleep,
} from '@/services/http-client';
import { throttle } from '@/services/rate-limiter';
import { storageGet, storageSet } from '@/services/storage';
import { isApiKeyExpired } from '@/shared/core';

export const VT_API = 'https://www.virustotal.com/api/v3';

const VT_API_KEY = 'vtApiKey';
const VT_API_KEY_SAVED_AT = 'vtApiKeySavedAt';

export const VT_ANALYSIS_POLL_MAX = 8;
export const VT_ANALYSIS_POLL_INTERVAL_MS = 20_000;

export interface VtApiError extends Error {
  errorKey?: string;
  errorVars?: Record<string, string>;
  vtStatus?: number;
  vtCode?: string;
  iocKind?: string;
}

export interface VtQuotaBucket {
  used: number;
  allowed: number;
  remaining: number;
}

export interface VtQuotasResult {
  ok: boolean;
  error?: string;
  detail?: string;
  daily?: VtQuotaBucket | null;
  monthly?: VtQuotaBucket | null;
  fetchedAt?: number;
}

export interface VtConnectionTestResult {
  ok: boolean;
  error?: string;
  detail?: string;
  username?: string;
}

export interface VtAnalysisPollOptions {
  enabled?: boolean;
  maxAttempts?: number;
  intervalMs?: number;
  iocKind?: string;
  signal?: AbortSignal;
  onProgress?: (progress: {
    status: string;
    attempt: number;
    maxAttempts: number;
  }) => void;
}

export interface VtAnalysisPollResult {
  ok: boolean;
  skipped?: boolean;
  status?: string;
  attempts?: number;
}

export interface VtFetchMeta {
  iocKind?: string;
}

interface StoredKeyResult {
  key: string;
  isExpired: boolean;
}

// Storage'daki VT API anahtarını okur; 14 günlük süre dolmuşsa expired işaretler.
async function getStoredKeyWithExpiry(
  keyName: string,
  savedAtName: string,
): Promise<StoredKeyResult> {
  const data = await storageGet([keyName, savedAtName]);
  const key = String(data[keyName] ?? '').trim();
  const savedAt = Number(data[savedAtName]);
  const expired = !!(key && Number.isFinite(savedAt) && savedAt > 0 && isApiKeyExpired(savedAt));
  return { key, isExpired: expired };
}

// Kayıtlı API anahtarını ve kayıt zaman damgasını storage'dan temizler.
async function clearStoredKey(keyName: string, savedAtName: string): Promise<void> {
  await storageSet({ [keyName]: '', [savedAtName]: 0 });
}

// VT anahtarı yapılandırılmış ve süresi dolmamış mı diye kontrol eder (throw etmez).
export async function hasVtApiKey(): Promise<boolean> {
  const stored = await getStoredKeyWithExpiry(VT_API_KEY, VT_API_KEY_SAVED_AT);
  if (stored.isExpired) {
    await clearStoredKey(VT_API_KEY, VT_API_KEY_SAVED_AT);
    return false;
  }
  return !!stored.key;
}

// Geçerli VT API anahtarını döner; eksik veya süresi dolmuşsa i18n anahtarlı hata fırlatır.
export async function getApiKey(): Promise<string> {
  const stored = await getStoredKeyWithExpiry(VT_API_KEY, VT_API_KEY_SAVED_AT);
  if (stored.isExpired) {
    await clearStoredKey(VT_API_KEY, VT_API_KEY_SAVED_AT);
    const expiredErr = new Error(
      'VirusTotal API key expired (14 days). Set a new key in options.',
    ) as VtApiError;
    expiredErr.errorKey = 'errorVtKeyExpired';
    expiredErr.errorVars = {};
    throw expiredErr;
  }
  if (!stored.key) {
    const missingErr = new Error(
      'Configure your VirusTotal API key in extension options.',
    ) as VtApiError;
    missingErr.errorKey = 'errorVtNoKey';
    missingErr.errorVars = {};
    throw missingErr;
  }
  return stored.key;
}

// VT HTTP hata gövdesinden error.code ve error.message alanlarını ayıklar.
function parseVtErrorBody(text: string): { code: string; message: string } | null {
  if (!text) {
    return null;
  }
  try {
    const j = JSON.parse(text) as { error?: { code?: unknown; message?: unknown } };
    const err = j?.error;
    if (!err || typeof err !== 'object') {
      return null;
    }
    return {
      code: err.code != null ? String(err.code) : '',
      message: err.message != null ? String(err.message) : '',
    };
  } catch {
    return null;
  }
}

// HTTP durum kodunu popup'ta gösterilecek i18n errorKey ve errorVars eşlemesine çevirir.
function classifyVtHttpError(
  status: number,
  parsed: { code: string; message: string } | null,
  iocKind: string,
): { errorKey: string; errorVars: Record<string, string> } {
  const st = Number(status) || 0;
  if (st === 404) {
    return { errorKey: 'errorVtNotFound', errorVars: { kind: iocKind || '' } };
  }
  if (st === 401 || st === 403) {
    return { errorKey: 'errorVtUnauthorized', errorVars: {} };
  }
  if (st === 429) {
    return { errorKey: 'errorVtRateLimit', errorVars: {} };
  }
  const detail = (parsed && parsed.message) || '';
  return {
    errorKey: 'errorVtGeneric',
    errorVars: { status: String(st), detail: detail.slice(0, 200) },
  };
}

// VT HTTP hatasını VtApiError olarak paketler (status, kod, i18n anahtarları).
function makeVtApiError(status: number, text: string, meta?: VtFetchMeta): VtApiError {
  const parsed = parseVtErrorBody(text);
  const kind = meta?.iocKind ?? '';
  const classified = classifyVtHttpError(status, parsed, kind);
  const fallback = (parsed && parsed.message) || text || `HTTP ${status}`;
  const err = new Error(fallback.slice(0, 500)) as VtApiError;
  err.vtStatus = status;
  err.vtCode = parsed?.code ?? '';
  err.errorKey = classified.errorKey;
  err.errorVars = classified.errorVars;
  err.iocKind = kind;
  return err;
}

// VT overall_quotas yanıtındaki tek bir kota bucket'ını sayısal struct'a dönüştürür.
function parseQuotaBucket(bucket: unknown): VtQuotaBucket | null {
  if (!bucket || typeof bucket !== 'object') {
    return null;
  }
  const b = bucket as { user?: { used?: unknown; allowed?: unknown }; used?: unknown; allowed?: unknown };
  const user = b.user && typeof b.user === 'object' ? b.user : b;
  const used = Number(user.used);
  const allowed = Number(user.allowed);
  if (!Number.isFinite(allowed) || allowed <= 0) {
    return null;
  }
  const usedN = Number.isFinite(used) && used >= 0 ? used : 0;
  return {
    used: usedN,
    allowed,
    remaining: Math.max(0, allowed - usedN),
  };
}

// GET /users/{key} ile anahtar geçerliliğini test eder; tarama kuyruğu ve throttle kullanmaz.
export async function testVtApiConnection(
  overrideKey?: string,
): Promise<VtConnectionTestResult> {
  let key = String(overrideKey ?? '').trim();
  if (!key) {
    const stored = await getStoredKeyWithExpiry(VT_API_KEY, VT_API_KEY_SAVED_AT);
    key = stored.key;
    if (stored.isExpired) {
      await clearStoredKey(VT_API_KEY, VT_API_KEY_SAVED_AT);
      return { ok: false, error: 'no_api_key' };
    }
  }
  if (!key) {
    return { ok: false, error: 'no_api_key' };
  }
  const url = `${VT_API}/users/${encodeURIComponent(key)}`;
  const res = await httpClient.get(url, {
    headers: { 'x-apikey': key },
  });
  const text = await res.text();
  if (res.status === 401 || res.status === 403) {
    return { ok: false, error: 'unauthorized' };
  }
  if (!res.ok) {
    return {
      ok: false,
      error: `http_${res.status}`,
      detail: text ? text.slice(0, 300) : '',
    };
  }
  try {
    const data = JSON.parse(text) as {
      data?: { attributes?: { username?: string; first_name?: string } };
    };
    const attrs = data?.data?.attributes;
    const username = attrs && (attrs.username || attrs.first_name || '');
    return { ok: true, username: String(username || '').trim() };
  } catch {
    return { ok: false, error: 'bad_json' };
  }
}

// Günlük ve aylık VT API kota kullanımını sorgular (ayarlar ekranı için).
export async function fetchVtQuotas(overrideKey?: string): Promise<VtQuotasResult> {
  let key = String(overrideKey ?? '').trim();
  if (!key) {
    const stored = await getStoredKeyWithExpiry(VT_API_KEY, VT_API_KEY_SAVED_AT);
    key = stored.key;
    if (stored.isExpired || !key) {
      return { ok: false, error: 'no_api_key' };
    }
  }
  const url = `${VT_API}/users/${encodeURIComponent(key)}/overall_quotas`;
  const res = await httpClient.get(url, {
    headers: { 'x-apikey': key },
  });
  const text = await res.text();
  if (res.status === 401 || res.status === 403) {
    return { ok: false, error: 'unauthorized' };
  }
  if (!res.ok) {
    return { ok: false, error: `http_${res.status}`, detail: text ? text.slice(0, 200) : '' };
  }
  try {
    const data = JSON.parse(text) as {
      data?: {
        attributes?: {
          api_requests_daily?: unknown;
          api_requests_monthly?: unknown;
        };
      };
    };
    const attrs = data?.data?.attributes;
    return {
      ok: true,
      daily: parseQuotaBucket(attrs?.api_requests_daily),
      monthly: parseQuotaBucket(attrs?.api_requests_monthly),
      fetchedAt: Date.now(),
    };
  } catch {
    return { ok: false, error: 'bad_json' };
  }
}

// Analiz job'ının completed olmasını belirli aralıklarla bekler; her poll bir kota birimi tüketir.
export async function pollVtAnalysis(
  analysisId: string,
  opts?: VtAnalysisPollOptions,
): Promise<VtAnalysisPollResult> {
  const options = opts ?? {};
  const id = String(analysisId ?? '').trim();
  if (!id || options.enabled === false) {
    return { ok: false, skipped: true };
  }
  const maxAttempts =
    Number(options.maxAttempts) > 0 ? Number(options.maxAttempts) : VT_ANALYSIS_POLL_MAX;
  const intervalMs =
    Number(options.intervalMs) > 0 ? Number(options.intervalMs) : VT_ANALYSIS_POLL_INTERVAL_MS;
  const meta: VtFetchMeta = { iocKind: options.iocKind ?? '' };
  const signal = options.signal;
  let lastStatus = '';
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) {
      const err = new Error('Scan aborted');
      err.name = 'AbortError';
      throw err;
    }
    if (attempt > 0) {
      await sleep(intervalMs, signal);
    }
    let json: unknown;
    try {
      json = await vtFetch(
        `/analyses/${encodeURIComponent(id)}`,
        { method: 'GET', signal },
        meta,
      );
    } catch (e) {
      const err = e as VtApiError;
      if (err?.vtStatus === 404 && attempt + 1 < maxAttempts) {
        continue;
      }
      throw e;
    }
    const data = json as { data?: { attributes?: { status?: string } } };
    const attrs = data?.data?.attributes;
    lastStatus = attrs?.status ? String(attrs.status) : '';
    if (lastStatus === 'completed') {
      return { ok: true, status: lastStatus, attempts: attempt + 1 };
    }
    if (typeof options.onProgress === 'function') {
      options.onProgress({
        status: lastStatus || 'queued',
        attempt: attempt + 1,
        maxAttempts,
      });
    }
  }
  return { ok: false, status: lastStatus || 'timeout', attempts: maxAttempts };
}

// Rate limit ve retry ile VT v3 API çağrısı yapar; hataları VtApiError olarak fırlatır.
export async function vtFetch(
  path: string,
  init?: RequestInit,
  meta?: VtFetchMeta,
): Promise<unknown> {
  return throttle('vt', async () => {
    if (init?.signal?.aborted) {
      const err = new Error('Scan aborted');
      err.name = 'AbortError';
      throw err;
    }
    const key = await getApiKey();
    const headers: Record<string, string> = {
      'x-apikey': key,
      ...(init?.headers as Record<string, string> | undefined),
    };
    const { response, text } = await integrationFetchWithRetry('vt', VT_API + path, {
      method: init?.method ?? 'GET',
      headers,
      body: init?.body ?? undefined,
      signal: init?.signal,
    });
    if (!response.ok) {
      throw makeVtApiError(response.status, text, meta);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      const err = new Error('Invalid JSON from VirusTotal') as VtApiError;
      err.errorKey = 'errorVtBadJson';
      err.errorVars = {};
      throw err;
    }
  });
}
