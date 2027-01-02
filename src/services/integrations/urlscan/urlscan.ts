import { assertPublicRoutableIp } from '@/core/ioc/detect';
import { isLookupTimeoutError, isNetworkError, makeProviderError } from '@/core/integrations/provider-error';
import type { TestConnectionResponse } from '@/messaging/protocol';
import {
  integrationRequest,
  type IntegrationRequestResult,
} from '@/services/integrations/http';
import { getStoredApiKeyState } from '@/services/storage';
import { getCatalogEntry, type IocKindId } from '@/shared/integrations/catalog';

import {
  emptyUrlscanResult,
  parseUrlscanResultVerdict,
  parseUrlscanSearchResponse,
  scopeUrlscanVerdictToTarget,
  searchHitHasEngineVerdict,
  withUrlscanVerdict,
  type UrlscanSearchResult,
} from './parse';

const URLSCAN_SEARCH_ENDPOINT = 'https://urlscan.io/api/v1/search';
const URLSCAN_RESULT_LIMIT = 10;

function urlscanHttpTimeoutMs(): number {
  const fromCatalog = getCatalogEntry('urlscan')?.httpTimeoutMs;
  if (typeof fromCatalog === 'number' && fromCatalog > 0) {
    return fromCatalog;
  }
  return 12_000;
}

export class UrlscanHttpError extends Error {
  readonly status: number;
  readonly errorKey: string;
  readonly errorVars?: Record<string, string | number>;

  constructor(message: string, status: number, errorKey: string, errorVars?: Record<string, string | number>) {
    super(message);
    this.name = 'UrlscanHttpError';
    this.status = status;
    this.errorKey = errorKey;
    this.errorVars = errorVars;
  }
}

export function classifyUrlscanHttpError(status: number, data?: unknown): string {
  if (status === 400) {
    const message = responseDetail(data, '');
    if (/api[\s_-]*key/i.test(message) && /invalid|format|malformed|missing|required|expired|revoked|not found/i.test(message)) {
      return 'errorUrlscanInvalidKey';
    }
    if (/could not resolve|cannot resolve|failed to resolve|ENOTFOUND|NXDOMAIN|DNS (?:error|lookup|resolution)/i.test(message)) return 'errorUrlscanDns';
    if (/certificate|\bTLS\b|\bSSL\b|ERR_CERT_/i.test(message)) return 'errorUrlscanTargetTls';
    if (/timed?\s*out|timeout|ERR_TIMED_OUT/i.test(message)) return 'errorUrlscanTargetTimeout';
    if (/connection refused|connection reset|ECONNREFUSED|ERR_CONNECTION_|unreachable/i.test(message)) return 'errorUrlscanTargetConnection';
    return 'errorUrlscanRequestRejected';
  }
  if (status === 401) return 'errorUrlscanUnauthorized';
  if (status === 403) return 'errorUrlscanForbidden';
  if (status === 429) return 'errorUrlscanRateLimit';
  if (status >= 500) return 'errorUrlscanUnavailable';
  return 'errorUrlscanGeneric';
}

export function escapeUrlscanQueryValue(value: string): string {
  return value.replace(/([+\-=<>!(){}\[\]^"~*?:\\/&|])/g, '\\$1');
}

export function buildUrlscanQuery(ioc: string, kind: IocKindId): string {
  const escaped = escapeUrlscanQueryValue(ioc.trim());
  if (kind === 'ip') {
    return `page.ip:"${escaped}" AND date:>now-1y`;
  }
  if (kind === 'domain') {
    return `(page.domain:"${escaped}" OR task.domain:"${escaped}") AND date:>now-1y`;
  }
  if (kind === 'url') {
    return `(page.url.keyword:"${escaped}" OR task.url.keyword:"${escaped}") AND date:>now-1y`;
  }
  throw makeProviderError('Unsupported URLScan.io IOC type', 'errorUrlscanInvalidIoc');
}

function responseDetail(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return fallback;
  }
  const row = data as Record<string, unknown>;
  const values: unknown[] = [row.message, row.description, row.error];
  if (Array.isArray(row.errors)) {
    for (const item of row.errors.slice(0, 3)) {
      if (item && typeof item === 'object') {
        const error = item as Record<string, unknown>;
        values.push(error.title, error.detail);
      }
    }
  }
  const parts = values.filter((v): v is string => typeof v === 'string' && !!v.trim());
  return parts.length ? [...new Set(parts.map(v => v.trim()))].join(' · ') : fallback;
}

/** Return a bounded text reason, redacting the credential before truncation. */
export function urlscanHttpErrorFields(status: number, data: unknown, apiKey: string): {
  errorKey: string; errorVars?: Record<string, string | number>;
} {
  const errorKey = classifyUrlscanHttpError(status, data);
  if (errorKey !== 'errorUrlscanRequestRejected') return { errorKey };
  let reason = responseDetail(data, 'HTTP 400');
  if (apiKey) {
    for (const secret of [apiKey, encodeURIComponent(apiKey)]) reason = reason.split(secret).join('[REDACTED]');
  }
  reason = reason.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 180);
  return { errorKey, errorVars: { reason } };
}

async function fetchUrlscanVerdict(
  uuid: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<ReturnType<typeof parseUrlscanResultVerdict> | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid)) {
    return null;
  }
  let response: IntegrationRequestResult<unknown>;
  try {
    response = await integrationRequest<unknown>({
      id: 'urlscan',
      url: `https://urlscan.io/api/v1/result/${uuid}/`,
      method: 'GET',
      headers: { Accept: 'application/json' },
      authHeader: { name: 'API-Key', value: apiKey },
      signal,
      timeoutMs: urlscanHttpTimeoutMs(),
    });
  } catch (error) {
    if (signal?.aborted || isNetworkError(error) || (error as Error | undefined)?.name === 'AbortError') throw error;
    if (isLookupTimeoutError(error)) {
      throw makeProviderError('URLScan.io request timed out', 'errorPeerTimeout');
    }
    throw makeProviderError(
      'URLScan.io is temporarily unavailable',
      'errorUrlscanUnavailable',
    );
  }
  // A result can still be processing (404) or can have been deleted (410).
  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) {
    const fallback = `URLScan.io HTTP ${response.status}`;
    const fields = urlscanHttpErrorFields(response.status, response.data, apiKey);
    throw new UrlscanHttpError(
      fallback,
      response.status,
      fields.errorKey,
      fields.errorVars,
    );
  }
  if (response.text && response.data == null) {
    throw makeProviderError('URLScan.io returned malformed JSON', 'errorUrlscanMalformed');
  }
  try {
    return parseUrlscanResultVerdict(response.data ?? {});
  } catch {
    throw makeProviderError('URLScan.io returned an unexpected response', 'errorUrlscanMalformed');
  }
}

export async function searchUrlscan(
  ioc: string,
  kind: IocKindId,
  apiKey: string,
  opts?: {
    signal?: AbortSignal;
    useThrottle?: boolean;
    size?: number;
    /** false skips the Result API verdict request (connection test). */
    enrichVerdict?: boolean;
  },
): Promise<UrlscanSearchResult> {
  const key = apiKey.trim();
  if (!key) {
    throw makeProviderError('URLScan.io API key is not configured', 'errorUrlscanNoKey');
  }
  if (kind === 'ip') {
    assertPublicRoutableIp(ioc);
  }
  if (kind !== 'ip' && kind !== 'domain' && kind !== 'url') {
    throw makeProviderError('Unsupported URLScan.io IOC type', 'errorUrlscanInvalidIoc');
  }

  const url = new URL(URLSCAN_SEARCH_ENDPOINT);
  url.searchParams.set('q', buildUrlscanQuery(ioc, kind));
  url.searchParams.set('size', String(Math.min(URLSCAN_RESULT_LIMIT, Math.max(1, opts?.size ?? URLSCAN_RESULT_LIMIT))));
  url.searchParams.set('datasource', 'scans');

  let response: IntegrationRequestResult<unknown>;
  try {
    response = await integrationRequest<unknown>({
      id: 'urlscan',
      url: url.toString(),
      method: 'GET',
      headers: { Accept: 'application/json' },
      authHeader: { name: 'API-Key', value: key },
      signal: opts?.signal,
      timeoutMs: urlscanHttpTimeoutMs(),
      useThrottle: opts?.useThrottle,
    });
  } catch (error) {
    if (opts?.signal?.aborted || isNetworkError(error) || (error as Error | undefined)?.name === 'AbortError') {
      throw error;
    }
    if (isLookupTimeoutError(error)) {
      throw makeProviderError('URLScan.io request timed out', 'errorPeerTimeout');
    }
    throw makeProviderError(
      'URLScan.io is temporarily unavailable',
      'errorUrlscanUnavailable',
    );
  }

  if (response.status === 404) {
    return emptyUrlscanResult();
  }
  if (!response.ok) {
    const fallback = `URLScan.io HTTP ${response.status}`;
    const fields = urlscanHttpErrorFields(response.status, response.data, key);
    throw new UrlscanHttpError(
      fallback,
      response.status,
      fields.errorKey,
      fields.errorVars,
    );
  }
  if (response.text && response.data == null) {
    throw makeProviderError('URLScan.io returned malformed JSON', 'errorUrlscanMalformed');
  }
  let result: UrlscanSearchResult;
  try {
    result = parseUrlscanSearchResponse(response.data ?? {});
  } catch {
    throw makeProviderError('URLScan.io returned an unexpected response', 'errorUrlscanMalformed');
  }
  if (
    opts?.enrichVerdict !== false &&
    result.classification === 'unknown' &&
    result.latest?.uuid &&
    !searchHitHasEngineVerdict(response.data)
  ) {
    try {
      const verdict = await fetchUrlscanVerdict(result.latest.uuid, key, opts?.signal);
      if (verdict) result = withUrlscanVerdict(result, verdict);
    } catch (error) {
      if (opts?.signal?.aborted || (error as Error | undefined)?.name === 'AbortError') throw error;
      // The scan itself was found; only the verdict is missing. Show the hit as unclassified.
      result = { ...result, classification: 'unknown', verdictUnavailable: true };
    }
  }
  return scopeUrlscanVerdictToTarget(result, { kind, value: ioc });
}

export async function testUrlscanConnection(apiKey?: string): Promise<TestConnectionResponse> {
  const override = String(apiKey ?? '').trim();
  const stored = override ? null : await getStoredApiKeyState('urlscan');
  const key = override || stored?.key || '';
  if (!key) {
    return { ok: false, error: 'no_api_key', detail: 'URLScan.io API key is not configured' };
  }
  try {
    await searchUrlscan('example.com', 'domain', key, {
      useThrottle: false,
      size: 1,
      enrichVerdict: false,
    });
    return { ok: true };
  } catch (error) {
    const row = error as { errorKey?: string; message?: string };
    const unauthorized = row.errorKey === 'errorUrlscanUnauthorized';
    return {
      ok: false,
      error: unauthorized ? 'unauthorized' : 'request_failed',
      errorKey: row.errorKey ?? 'errorUrlscanGeneric',
      detail: String(row.message || 'URLScan.io connection test failed').slice(0, 180),
    };
  }
}
