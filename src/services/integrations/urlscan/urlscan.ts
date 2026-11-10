import { assertPublicRoutableIp } from '@/core/ioc/detect';
import { makeProviderError } from '@/core/integrations/provider-error';
import type { TestConnectionResponse } from '@/messaging/protocol';
import {
  integrationRequest,
  type IntegrationRequestResult,
} from '@/services/integrations/http';
import { getStoredApiKeyState } from '@/services/storage';
import type { IocKindId } from '@/shared/integrations/catalog';

import {
  emptyUrlscanResult,
  parseUrlscanResultVerdict,
  parseUrlscanSearchResponse,
  withUrlscanVerdict,
  type UrlscanSearchResult,
} from './parse';

const URLSCAN_SEARCH_ENDPOINT = 'https://urlscan.io/api/v1/search';
const URLSCAN_RESULT_LIMIT = 10;

export class UrlscanHttpError extends Error {
  readonly status: number;
  readonly errorKey: string;

  constructor(message: string, status: number, errorKey: string) {
    super(message);
    this.name = 'UrlscanHttpError';
    this.status = status;
    this.errorKey = errorKey;
  }
}

export function classifyUrlscanHttpError(status: number): string {
  if (status === 400) return 'errorUrlscanInvalidIoc';
  if (status === 401 || status === 403) return 'errorUrlscanUnauthorized';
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
  const detail = row.message ?? row.description ?? row.error;
  return typeof detail === 'string' && detail.trim()
    ? detail.trim().slice(0, 180)
    : fallback;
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
      timeoutMs: 12_000,
    });
  } catch (error) {
    if (signal?.aborted || (error as Error | undefined)?.name === 'AbortError') throw error;
    throw makeProviderError(
      'URLScan.io is temporarily unavailable',
      'errorUrlscanUnavailable',
    );
  }
  // A result can still be processing (404) or can have been deleted (410).
  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) {
    const fallback = `URLScan.io HTTP ${response.status}`;
    throw new UrlscanHttpError(
      responseDetail(response.data, fallback),
      response.status,
      classifyUrlscanHttpError(response.status),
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
  opts?: { signal?: AbortSignal; useThrottle?: boolean; size?: number },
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
      timeoutMs: 12_000,
      useThrottle: opts?.useThrottle,
    });
  } catch (error) {
    if (opts?.signal?.aborted || (error as Error | undefined)?.name === 'AbortError') {
      throw error;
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
    throw new UrlscanHttpError(
      responseDetail(response.data, fallback),
      response.status,
      classifyUrlscanHttpError(response.status),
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
  if (result.classification === 'unknown' && result.latest?.uuid) {
    const verdict = await fetchUrlscanVerdict(result.latest.uuid, key, opts?.signal);
    return verdict ? withUrlscanVerdict(result, verdict) : result;
  }
  return result;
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
    });
    return { ok: true };
  } catch (error) {
    const row = error as { errorKey?: string; message?: string };
    const unauthorized = row.errorKey === 'errorUrlscanUnauthorized';
    return {
      ok: false,
      error: unauthorized ? 'unauthorized' : 'request_failed',
      detail: String(row.message || 'URLScan.io connection test failed').slice(0, 180),
    };
  }
}
