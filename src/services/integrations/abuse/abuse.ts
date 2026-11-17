// AbuseIPDB v2 API istemcisi: IP check/reports, preset bayrakları ve IP tarama zenginleştirmesi.

import { assertPublicRoutableIp, detectIoc, isIpv6 } from '@/core/ioc/detect';
import { z } from 'zod';
import { integrationRequest } from '@/services/integrations/http';
import { isLookupTimeoutError, toLookupError } from '@/core/integrations/provider-error';
import { getStoredApiKeyState } from '@/services/storage';
import { presetToAbuseFlags } from '@/shared/presets';
import type { AbuseFlags } from '@/shared/presets';

import {
  ABUSE_CATEGORIES,
  buildAbuseCategorySummary,
  classifyAbuseHttpError,
  type AbuseEnrichmentResult,
  type AbuseLookupSuccess,
} from './abuse-parse';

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

// Geçerli AbuseIPDB API anahtarını döner; yoksa veya süresi dolmuşsa null.
// TTL temizliği `getStoredApiKeyState` / `clearStoredKey` sahibidir.
async function getAbuseApiKey(): Promise<string | null> {
  const abuse = await getStoredApiKeyState('abuse');
  if (abuse.expired || !abuse.key) {
    return null;
  }
  return abuse.key;
}

// AbuseIPDB anahtarı yapılandırılmış ve süresi dolmamış mı diye kontrol eder.
export async function hasAbuseApiKey(): Promise<boolean> {
  return !!(await getAbuseApiKey());
}

// IP taraması için AbuseIPDB maxAge, overallDays ve includeReports bayraklarını çözer.
function resolveAbuseFlags(opts: EnrichAbuseForIpOptions): AbuseFlags {
  if (opts.abuseFlags) {
    return opts.abuseFlags;
  }
  return presetToAbuseFlags(opts.scanPreset);
}

interface AbuseApiPayload {
  data?: Record<string, unknown>;
  errors?: Array<{ detail?: string }>;
}

const checkDataSchema = z.object({
  abuseConfidenceScore: z.number().int().min(0).max(100),
  ipAddress: z.string().optional(),
}).passthrough();

function validateCheckData(payload: AbuseApiPayload, ip: string) {
  const parsed = checkDataSchema.safeParse(payload.data);
  const canonicalIp = (value: string): string => {
    const detected = detectIoc(value);
    if (detected.kind !== 'ip') return '';
    return isIpv6(detected.value) ? new URL(`https://[${detected.value}]/`).hostname : detected.value;
  };
  if (!parsed.success || (parsed.data.ipAddress !== undefined &&
    (!canonicalIp(parsed.data.ipAddress) || canonicalIp(parsed.data.ipAddress) !== canonicalIp(ip)))) {
    throw new AbuseHttpError('Unexpected AbuseIPDB check response', { errorKey: 'errorAbuseGeneric' });
  }
  return parsed.data;
}

// Rate limit ve retry ile AbuseIPDB API çağrısı yapar; HTTP hatalarını AbuseHttpError olarak fırlatır.
async function fetchAbuseJson(
  url: URL,
  apiKey: string,
  signal?: AbortSignal,
  opts?: { useThrottle?: boolean },
): Promise<AbuseApiPayload> {
  const key = String(apiKey || '').trim();
  const { ok, status, text, data } = await integrationRequest<AbuseApiPayload>({
    id: 'abuse',
    url: url.toString(),
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
    authHeader: key ? { name: 'Key', value: key } : undefined,
    useThrottle: opts?.useThrottle,
  });

  if (text && data == null) {
    throw new AbuseHttpError(`JSON parse error. HTTP ${status}`, {
      abuseStatus: status,
      errorKey: 'errorAbuseGeneric',
    });
  }

  if (!ok) {
    const detail =
      data?.errors?.[0]?.detail != null
        ? String(data.errors[0].detail)
        : `HTTP ${status}`;
    throw new AbuseHttpError(detail, {
      abuseStatus: status,
      errorKey: classifyAbuseHttpError(status),
    });
  }

  return data ?? {};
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
  const checkData = validateCheckData(checkPayload, ip);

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
    score,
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
  /** When abuseFlags omitted — resolve via presetToAbuseFlags (no settings import). */
  scanPreset?: unknown;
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
    const flags = resolveAbuseFlags(opts);
    return await runAbuseLookup(
      ip,
      apiKey,
      flags.maxAgeInDays,
      flags.overallDays,
      flags.includeReports,
      opts.signal,
    );
  } catch (e) {
    const asPeerTimeout = () => {
      const mapped = toLookupError(e, 'Peer lookup timed out');
      return {
        ok: false as const,
        error: mapped.error,
        errorKey: mapped.errorKey ?? 'errorPeerTimeout',
        ...(mapped.errorVars ? { errorVars: mapped.errorVars } : {}),
      };
    };
    if ((e as Error)?.name === 'AbortError' || opts.signal?.aborted) {
      // AbortSignal.timeout uses AbortError — map to peer timeout for UI
      if (isLookupTimeoutError(e) && !opts.signal?.aborted) {
        return asPeerTimeout();
      }
      throw e;
    }
    if (isLookupTimeoutError(e)) {
      return asPeerTimeout();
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
    return { ok: false, error: 'no_api_key' };
  }

  try {
    const url = new URL('https://api.abuseipdb.com/api/v2/check');
    url.searchParams.set('ipAddress', '1.1.1.1');
    url.searchParams.set('maxAgeInDays', '30');
    const payload = await fetchAbuseJson(url, key, undefined, { useThrottle: false });
    validateCheckData(payload, '1.1.1.1');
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
