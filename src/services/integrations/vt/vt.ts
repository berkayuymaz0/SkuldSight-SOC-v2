// VirusTotal v3 API istemcisi: anahtar yönetimi, kota, analiz poll ve throttle'lı fetch.

import { parseRetryAfterSec, sleep } from '@/services/http-client';
import { integrationRequest, type IntegrationRequestResult } from '@/services/integrations/http';
import { markProviderDegradedFromHttpStatus } from '@/services/integrations/provider-health';
import { getStoredApiKeyState, storageGet, storageSet } from '@/services/storage';
import { normalizeApiKeyTtlDays } from '@/shared/core';
import { API_KEY_TTL_DAYS_KEY, VT_USER_HANDLE } from '@/shared/storage-keys';

export const VT_API = 'https://www.virustotal.com/api/v3';
const VT_USERS_ME = `${VT_API}/users/me`;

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
  /** Epoch ms after which no further poll is started. */
  deadlineAt?: number;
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
  /**
   * Enrichment on top of a verdict we already have: a single attempt, and a slow or
   * failing endpoint does not mark VT degraded. A 429 still does (shared quota).
   */
  optional?: boolean;
}

async function readCachedVtUserHandle(): Promise<string> {
  const data = await storageGet([VT_USER_HANDLE]);
  return String(data[VT_USER_HANDLE] ?? '').trim();
}

async function writeCachedVtUserHandle(handle: string): Promise<void> {
  await storageSet({ [VT_USER_HANDLE]: handle });
}

function vtUserUrl(userSegment: string, suffix = ''): string {
  if (userSegment === 'me') {
    return `${VT_USERS_ME}${suffix}`;
  }
  return `${VT_API}/users/${encodeURIComponent(userSegment)}${suffix}`;
}

async function vtUserGet<T>(
  key: string,
  userSegment: string,
  suffix = '',
): Promise<IntegrationRequestResult<T>> {
  return integrationRequest<T>({
    id: 'vt',
    url: vtUserUrl(userSegment, suffix),
    method: 'GET',
    authHeader: { name: 'x-apikey', value: key },
    // Account endpoints never take a scan slot: VT documents overall_quotas as free of
    // API quota, and a popup opening must not delay the scan that follows it.
    useThrottle: false,
    // Says nothing about lookups, and may be probing a key that is not saved yet.
    trackHealth: false,
  });
}

function isVtCommunityHandle(candidate: string, apiKey: string): boolean {
  const id = candidate.trim();
  if (!id || id === 'me' || id === apiKey) {
    return false;
  }
  // VT API anahtarları genelde 64+ karakter; handle kısa alfanumerik string.
  return id.length < 48;
}

// VT anahtarı yapılandırılmış ve süresi dolmamış mı diye kontrol eder (throw etmez).
export async function hasVtApiKey(): Promise<boolean> {
  const vt = await getStoredApiKeyState('vt');
  return !!vt.key;
}

// Geçerli VT API anahtarını döner; eksik veya süresi dolmuşsa i18n anahtarlı hata fırlatır.
export async function getApiKey(): Promise<string> {
  const vt = await getStoredApiKeyState('vt');
  if (vt.expired) {
    const ttlData = await storageGet([API_KEY_TTL_DAYS_KEY]);
    const days = normalizeApiKeyTtlDays(ttlData[API_KEY_TTL_DAYS_KEY]);
    const expiredErr = new Error(
      `VirusTotal API key expired (${days} days). Set a new key in options.`,
    ) as VtApiError;
    expiredErr.errorKey = 'errorVtKeyExpired';
    expiredErr.errorVars = { days: String(days) };
    throw expiredErr;
  }
  if (!vt.key) {
    const missingErr = new Error(
      'Configure your VirusTotal API key in extension options.',
    ) as VtApiError;
    missingErr.errorKey = 'errorVtNoKey';
    missingErr.errorVars = {};
    throw missingErr;
  }
  return vt.key;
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

interface VtUserResource {
  id?: string;
  attributes?: {
    username?: string;
    first_name?: string;
    last_name?: string;
    quotas?: {
      api_requests_daily?: unknown;
      api_requests_monthly?: unknown;
    };
  };
}

interface VtOverallQuotasPayload {
  api_requests_daily?: unknown;
  api_requests_monthly?: unknown;
}

function extractVtQuotaBuckets(source: VtOverallQuotasPayload | undefined): {
  daily: VtQuotaBucket | null;
  monthly: VtQuotaBucket | null;
} {
  return {
    daily: parseQuotaBucket(source?.api_requests_daily),
    monthly: parseQuotaBucket(source?.api_requests_monthly),
  };
}

function hasVtQuotaBuckets(
  buckets: { daily: VtQuotaBucket | null; monthly: VtQuotaBucket | null },
): boolean {
  return !!(buckets.daily || buckets.monthly);
}

// VT user yanıtından gösterilecek etiketi üretir (handle > username > ad soyad).
function formatVtUserLabel(user: VtUserResource | undefined): string {
  if (!user) {
    return '';
  }
  const id = String(user.id ?? '').trim();
  if (id && id !== 'me') {
    return id;
  }
  const attrs = user.attributes;
  const username = String(attrs?.username ?? '').trim();
  if (username) {
    return username;
  }
  const first = String(attrs?.first_name ?? '').trim();
  const last = String(attrs?.last_name ?? '').trim();
  const full = [first, last].filter(Boolean).join(' ');
  return full || first;
}

// VT community handle'ını önbellekten veya /users/me kimliğinden çözer.
// Secret asla URL path'ine yazılmaz (yalnızca x-apikey header).
async function resolveVtUserHandle(
  key: string,
  meUser?: VtUserResource,
  opts?: { canCache?: boolean },
): Promise<string> {
  const canCache = opts?.canCache !== false;

  if (canCache) {
    const cached = await readCachedVtUserHandle();
    if (cached) {
      return cached;
    }
  }

  const fromMeId = meUser?.id ? String(meUser.id).trim() : '';
  if (isVtCommunityHandle(fromMeId, key)) {
    if (canCache) {
      await writeCachedVtUserHandle(fromMeId);
    }
    return fromMeId;
  }

  return '';
}

async function fetchOverallQuotaBuckets(
  key: string,
  userSegment: string,
): Promise<{ daily: VtQuotaBucket | null; monthly: VtQuotaBucket | null } | null> {
  const res = await vtUserGet<{ data?: VtOverallQuotasPayload }>(
    key,
    userSegment,
    '/overall_quotas',
  );
  if (res.status === 401) {
    return null;
  }
  if (!res.ok || !res.data?.data) {
    return null;
  }
  const buckets = extractVtQuotaBuckets(res.data.data);
  return hasVtQuotaBuckets(buckets) ? buckets : null;
}

// GET /users/me ile anahtar geçerliliğini test eder; handle önbellekten veya güvenli çözümle gelir.
export async function testVtApiConnection(
  overrideKey?: string,
): Promise<VtConnectionTestResult> {
  let key = String(overrideKey ?? '').trim();
  let canCache = true;
  if (!key) {
    const vt = await getStoredApiKeyState('vt');
    key = vt.key;
    if (vt.expired || !key) {
      return { ok: false, error: 'no_api_key' };
    }
  } else {
    const stored = await getStoredApiKeyState('vt');
    canCache = stored.key === key;
  }
  if (!key) {
    return { ok: false, error: 'no_api_key' };
  }
  const me = await vtUserGet<{ data?: VtUserResource }>(key, 'me');
  if (me.status === 401 || me.status === 403) {
    return { ok: false, error: 'unauthorized' };
  }
  if (!me.ok) {
    return {
      ok: false,
      error: `http_${me.status}`,
      detail: me.text ? me.text.slice(0, 300) : '',
    };
  }
  if (!me.data) {
    return { ok: false, error: 'bad_json' };
  }
  const meUser = me.data.data;
  const handle = await resolveVtUserHandle(key, meUser, { canCache });
  const username = handle || formatVtUserLabel(meUser);
  return { ok: true, username };
}

// Günlük ve aylık VT API kota kullanımını sorgular (ayarlar ekranı için).
// Yalnızca header auth + /users/me veya cached community handle — key asla path'te yok.
export async function fetchVtQuotas(overrideKey?: string): Promise<VtQuotasResult> {
  let key = String(overrideKey ?? '').trim();
  let canCache = true;
  if (!key) {
    const vt = await getStoredApiKeyState('vt');
    key = vt.key;
    if (vt.expired || !key) {
      return { ok: false, error: 'no_api_key' };
    }
  } else {
    const stored = await getStoredApiKeyState('vt');
    canCache = stored.key === key;
  }

  const cachedHandle = canCache ? await readCachedVtUserHandle() : '';
  const secureSegments = cachedHandle ? [cachedHandle, 'me'] : ['me'];

  for (const segment of secureSegments) {
    const buckets = await fetchOverallQuotaBuckets(key, segment);
    if (buckets) {
      return { ok: true, ...buckets, fetchedAt: Date.now() };
    }
  }

  const me = await vtUserGet<{ data?: VtUserResource }>(key, 'me');
  if (me.status === 401) {
    return { ok: false, error: 'unauthorized' };
  }
  if (me.ok && me.data?.data?.attributes?.quotas) {
    const buckets = extractVtQuotaBuckets(me.data.data.attributes.quotas);
    if (hasVtQuotaBuckets(buckets)) {
      return { ok: true, ...buckets, fetchedAt: Date.now() };
    }
  }

  const handle = await resolveVtUserHandle(key, me.data?.data, { canCache });
  if (handle && !secureSegments.includes(handle)) {
    const buckets = await fetchOverallQuotaBuckets(key, handle);
    if (buckets) {
      return { ok: true, ...buckets, fetchedAt: Date.now() };
    }
  }

  if (me.status === 403) {
    return { ok: false, error: 'unauthorized' };
  }
  return { ok: false, error: 'quota_unavailable' };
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
      if (options.deadlineAt != null && Date.now() + intervalMs > options.deadlineAt) {
        return { ok: false, status: lastStatus || 'timeout', attempts: attempt };
      }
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
  const key = await getApiKey();
  const optional = meta?.optional === true;
  const { ok, status, text, data, response } = await integrationRequest<unknown>({
    id: 'vt',
    url: VT_API + path,
    method: init?.method ?? 'GET',
    headers: {
      ...(init?.headers as Record<string, string> | undefined),
    },
    body: init?.body ?? undefined,
    signal: init?.signal ?? undefined,
    authHeader: { name: 'x-apikey', value: key },
    ...(optional ? { trackHealth: false, retry: false as const } : {}),
  });
  if (!ok) {
    if (optional && status === 429) {
      markProviderDegradedFromHttpStatus(
        'vt',
        status,
        parseRetryAfterSec(response?.headers.get('retry-after')),
      );
    }
    throw makeVtApiError(status, text, meta);
  }
  if (data == null && text) {
    const err = new Error('Invalid JSON from VirusTotal') as VtApiError;
    err.errorKey = 'errorVtBadJson';
    err.errorVars = {};
    throw err;
  }
  return data;
}
