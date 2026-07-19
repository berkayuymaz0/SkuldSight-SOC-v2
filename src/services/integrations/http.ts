// Ortak entegrasyon HTTP cephesi — throttle + retry + header-only auth.

import type { Options as KyOptions } from 'ky';

import { integrationFetchWithRetry } from '@/services/http-client';
import { throttle } from '@/services/rate-limiter';
import type { IntegrationId } from '@/services/rate-limiter/types';

export interface IntegrationAuthHeader {
  name: string;
  value: string;
}

export interface IntegrationRequestOptions {
  id: IntegrationId;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: KyOptions['body'];
  signal?: AbortSignal;
  /** Auth yalnızca header (x-apikey / Key / Bearer); URL path'te key yok. */
  authHeader?: IntegrationAuthHeader;
  /** Varsayılan json; text ham gövde döner (data null). */
  responseType?: 'json' | 'text';
  /** ky timeout (ms). */
  timeoutMs?: number;
  /** false ise çağıran zaten throttle içinde. Varsayılan true. */
  useThrottle?: boolean;
}

export interface IntegrationRequestResult<T = unknown> {
  ok: boolean;
  status: number;
  text: string;
  data: T | null;
  response: { status: number; ok: boolean; headers: Headers };
}

/**
 * throttle(id) + abort + integrationFetchWithRetry + text/json.
 */
export async function integrationRequest<T = unknown>(
  opts: IntegrationRequestOptions,
): Promise<IntegrationRequestResult<T>> {
  const run = async (): Promise<IntegrationRequestResult<T>> => {
    if (opts.signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.authHeader?.name && opts.authHeader.value) {
      headers[opts.authHeader.name] = opts.authHeader.value;
    }
    const kyOpts: KyOptions = {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body,
      signal: opts.signal,
    };
    if (opts.timeoutMs != null && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0) {
      kyOpts.timeout = opts.timeoutMs;
    }
    const { response, text } = await integrationFetchWithRetry(opts.id, opts.url, kyOpts);
    let data: T | null = null;
    if (opts.responseType !== 'text' && text) {
      try {
        data = JSON.parse(text) as T;
      } catch {
        data = null;
      }
    }
    return {
      ok: response.ok,
      status: response.status,
      text,
      data,
      response,
    };
  };

  if (opts.useThrottle === false) {
    return run();
  }
  return throttle(opts.id, run);
}
