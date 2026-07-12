// AbuseIPDB v2 API istemcisi: IP check/reports, preset bayrakları ve IP tarama zenginleştirmesi.

import { assertPublicRoutableIp } from '@/core/ioc/detect';
import { integrationFetchWithRetry } from '@/services/http-client';
import { throttle } from '@/services/rate-limiter';
import { storageGet, storageSet } from '@/services/storage';
import { isApiKeyExpired, STORAGE_KEYS } from '@/shared/core';
import {
  normalizeScanPresetsStorage,
  presetToAbuseFlags,
  resolvePresetForKind,
} from '@/shared/presets';
import type { AbuseFlags } from '@/shared/presets';

import {
  ABUSE_CATEGORIES,
  buildAbuseCategorySummary,
  classifyAbuseHttpError,
  type AbuseEnrichmentResult,
  type AbuseLookupResult,
  type AbuseLookupSuccess,
} from './abuse-parse';

const ABUSE_API_KEY = 'abuseipdbApiKey';
const ABUSE_API_KEY_SAVED_AT = 'abuseipdbApiKeySavedAt';

export class AbuseHttpError extends Error {
  abuseStatus?: number;
  errorKey?: string;

  constructor(message: string, opts?: { abuseStatus?: number; errorKey?: string }) {
    super(message);
    this.name = 'AbuseHttpError';
    this.abuseStatus = opts?.abuseStatus;
    this.errorKey = opts?.errorKey;
  }
}

interface StoredKeyResult {
  key: string;
  isExpired: boolean;
}

// Storage'daki AbuseIPDB API anahtarını okur; süre dolmuşsa expired işaretler.
async function getStoredKeyWithExpiry(keyName: string, savedAtName: string): Promise<StoredKeyResult> {
  const data = await storageGet([keyName, savedAtName]);
  const key = String(data[keyName] ?? '').trim();
  const savedAt = Number(data[savedAtName]);
  const isExpired = !!(key && Number.isFinite(savedAt) && savedAt > 0 && isApiKeyExpired(savedAt));
  return { key, isExpired };
}

// Kayıtlı AbuseIPDB anahtarını ve kayıt zaman damgasını storage'dan temizler.
async function clearStoredKey(keyName: string, savedAtName: string): Promise<void> {
  await storageSet({ [keyName]: '', [savedAtName]: 0 });
}

// Geçerli AbuseIPDB API anahtarını döner; yoksa veya süresi dolmuşsa null.
async function getAbuseApiKey(): Promise<string | null> {
  const stored = await getStoredKeyWithExpiry(ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT);
  if (stored.isExpired) {
    await clearStoredKey(ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT);
    return null;
  }
  return stored.key || null;
}

// AbuseIPDB anahtarı yapılandırılmış ve süresi dolmamış mı diye kontrol eder.
export async function hasAbuseApiKey(): Promise<boolean> {
  return !!(await getAbuseApiKey());
}

// Aktif scan preset profilini storage'dan okur.
async function loadScanPresetProfile(kind: string) {
  const data = await storageGet([
    STORAGE_KEYS.scanPreset,
    STORAGE_KEYS.scanPresets,
  ]);
  let presetId = data[STORAGE_KEYS.scanPreset];
  if (presetId !== 'quick' && presetId !== 'detailed' && presetId !== 'analyst') {
    presetId = 'quick';
  }
  const map = normalizeScanPresetsStorage(data[STORAGE_KEYS.scanPresets]);
  return resolvePresetForKind(map, presetId, kind);
}

// IP taraması için AbuseIPDB maxAge, overallDays ve includeReports bayraklarını çözer.
async function resolveAbuseFlagsForIp(profile?: unknown): Promise<AbuseFlags> {
  const prof = profile ?? (await loadScanPresetProfile('ip'));
  return presetToAbuseFlags(prof);
}

interface AbuseApiPayload {
  data?: Record<string, unknown>;
  errors?: Array<{ detail?: string }>;
}

// Rate limit ve retry ile AbuseIPDB API çağrısı yapar; HTTP hatalarını AbuseHttpError olarak fırlatır.
async function fetchAbuseJson(
  url: URL,
  apiKey: string,
  signal?: AbortSignal,
): Promise<AbuseApiPayload> {
  return throttle('abuse', async () => {
    if (signal?.aborted) {
      const err = new Error('Scan aborted');
      err.name = 'AbortError';
      throw err;
    }
    const headers: Record<string, string> = { Accept: 'application/json' };
    const key = String(apiKey || '').trim();
    if (key) {
      headers.Key = key;
    }

    const { response, text: rawText } = await integrationFetchWithRetry('abuse', url.toString(), {
      method: 'GET',
      headers,
      signal,
    });

    let payload: AbuseApiPayload | null = null;
    try {
      payload = rawText ? (JSON.parse(rawText) as AbuseApiPayload) : null;
    } catch {
      throw new AbuseHttpError(`JSON parse error. HTTP ${response.status}`, {
        abuseStatus: response.status,
        errorKey: 'errorAbuseGeneric',
      });
    }

    if (!response.ok) {
      const detail =
        payload?.errors?.[0]?.detail != null
          ? String(payload.errors[0].detail)
          : `HTTP ${response.status}`;
      throw new AbuseHttpError(detail, {
        abuseStatus: response.status,
        errorKey: classifyAbuseHttpError(response.status),
      });
    }

    return payload ?? {};
  });
}

// AbuseIPDB check (+ isteğe bağlı reports) uç noktalarından IP zenginleştirme sonucu üretir.
export async function runAbuseLookup(
  ip: string,
  apiKey: string,
  maxAgeInDays: number,
  overallDays: number,
  includeReports: boolean,
  signal?: AbortSignal,
): Promise<AbuseLookupSuccess> {
  assertPublicRoutableIp(ip);

  const checkUrl = new URL('https://api.abuseipdb.com/api/v2/check');
  checkUrl.searchParams.set('ipAddress', ip);
  checkUrl.searchParams.set('maxAgeInDays', String(overallDays));
  const checkPayload = await fetchAbuseJson(checkUrl, apiKey, signal);
  const checkData = checkPayload.data ?? {};

  let categoryBreakdown: AbuseLookupSuccess['categoryBreakdown'] = [];
  let windowReportTotal = 0;
  let fetchedReports = 0;
  let lastReportedAt =
    typeof checkData.lastReportedAt === 'string' ? checkData.lastReportedAt : null;

  if (includeReports) {
    if (signal?.aborted) {
      const err = new Error('Scan aborted');
      err.name = 'AbortError';
      throw err;
    }
    const perPage = 100;
    const reportsUrl = new URL('https://api.abuseipdb.com/api/v2/reports');
    reportsUrl.searchParams.set('ipAddress', ip);
    reportsUrl.searchParams.set('maxAgeInDays', String(maxAgeInDays));
    reportsUrl.searchParams.set('perPage', String(perPage));
    reportsUrl.searchParams.set('page', '1');
    const reportsPayload = await fetchAbuseJson(reportsUrl, apiKey, signal);
    const reportsData = reportsPayload.data ?? {};
    const pageResults = Array.isArray(reportsData.results) ? reportsData.results : [];
    const summary = buildAbuseCategorySummary(pageResults, ABUSE_CATEGORIES);
    categoryBreakdown = summary.categoryBreakdown;
    windowReportTotal = Number(reportsData.total ?? 0);
    fetchedReports = pageResults.length;
    lastReportedAt = summary.lastReportedAt ?? lastReportedAt;
  }

  const score = checkData.abuseConfidenceScore;
  return {
    ok: true,
    score:
      typeof score === 'number'
        ? score
        : score != null
          ? Number(score)
          : null,
    totalReports: checkData.totalReports != null ? Number(checkData.totalReports) : 0,
    windowDays: Number(maxAgeInDays),
    overallDays: Number(overallDays),
    includeReports: includeReports === true,
    windowReportTotal,
    fetchedReports,
    lastReportedAt,
    countryCode: typeof checkData.countryCode === 'string' ? checkData.countryCode : null,
    countryName: typeof checkData.countryName === 'string' ? checkData.countryName : null,
    isp: typeof checkData.isp === 'string' ? checkData.isp : null,
    domain: typeof checkData.domain === 'string' ? checkData.domain : null,
    categoryBreakdown,
    abuseLink: `https://www.abuseipdb.com/check/${encodeURIComponent(ip)}`,
  };
}

export interface EnrichAbuseForIpOptions {
  abuseFlags?: AbuseFlags;
  signal?: AbortSignal;
}

// IP taraması için AbuseIPDB zenginleştirmesini preset bayraklarıyla çalıştırır.
export async function enrichAbuseForIp(
  ip: string,
  opts: EnrichAbuseForIpOptions = {},
): Promise<AbuseEnrichmentResult> {
  const apiKey = await getAbuseApiKey();
  if (!apiKey) {
    return { ok: false, error: 'not_configured' };
  }

  try {
    assertPublicRoutableIp(ip);
  } catch (e) {
    const err = e as { message?: string; errorKey?: string };
    return {
      ok: false,
      error: err.message
        ? String(err.message)
        : 'Private or reserved IP addresses cannot be sent to external lookup services.',
      errorKey: err.errorKey ? String(err.errorKey) : 'errorPrivateIp',
    };
  }

  try {
    const flags = opts.abuseFlags ?? (await resolveAbuseFlagsForIp());
    return await runAbuseLookup(
      ip,
      apiKey,
      flags.maxAgeInDays,
      flags.overallDays,
      flags.includeReports,
      opts.signal,
    );
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' || opts.signal?.aborted) {
      throw e;
    }
    const err = e as AbuseHttpError;
    return {
      ok: false,
      error: err?.message ? String(err.message) : 'AbuseIPDB request failed',
      errorKey: err?.errorKey ? String(err.errorKey) : 'errorAbuseGeneric',
      abuseStatus: err?.abuseStatus != null ? err.abuseStatus : null,
    };
  }
}

export interface AbuseConnectionTestResult {
  ok: boolean;
  error?: string;
  detail?: string;
}

// 1.1.1.1 check isteği ile AbuseIPDB anahtar geçerliliğini test eder.
export async function testAbuseApiConnection(
  overrideKey?: string,
): Promise<AbuseConnectionTestResult> {
  let key = String(overrideKey ?? '').trim();
  if (!key) {
    key = (await getAbuseApiKey()) ?? '';
  }
  if (!key) {
    const stored = await getStoredKeyWithExpiry(ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT);
    if (stored.isExpired) {
      await clearStoredKey(ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT);
    }
    return { ok: false, error: 'no_api_key' };
  }

  try {
    const url = new URL('https://api.abuseipdb.com/api/v2/check');
    url.searchParams.set('ipAddress', '1.1.1.1');
    url.searchParams.set('maxAgeInDays', '30');
    await fetchAbuseJson(url, key);
    return { ok: true };
  } catch (e) {
    const err = e as Error;
    return {
      ok: false,
      error: 'request_failed',
      detail: err?.message ? String(err.message) : 'Request failed',
    };
  }
}
