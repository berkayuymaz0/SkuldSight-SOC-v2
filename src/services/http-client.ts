// Entegrasyon HTTP istekleri için retry, backoff, throttle ve paylaşımlı ky istemcisi.

import ky, { type KyResponse, type Options as KyOptions } from 'ky';

import { RETRY_CONFIGS } from './rate-limiter/configs';
import { throttle } from './rate-limiter';
import type { IntegrationId, RetryConfig } from './rate-limiter/types';
import { peekThrottlePriority } from './rate-limiter/request-priority';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import { readProviderResponseText } from './http-response';
import {
  markProviderDegradedFromHttpStatus,
  recordProviderRecovered,
  recordProviderResponse,
  recordProviderTimeout,
} from './integrations/provider-health';

/**
 * Upper bound for the summed back-off sleeps of one request. Beyond it the last
 * response (e.g. 429) is returned so callers surface the real provider error
 * instead of hitting the peer deadline while sleeping.
 */
export const MAX_TOTAL_RETRY_WAIT_MS = 20_000;

/** Runs one HTTP attempt — used to put every retry through the rate limiter. */
export type AttemptRunner = <R>(attempt: () => Promise<R>) => Promise<R>;

const runDirect: AttemptRunner = (attempt) => attempt();

// Retry döngüsünde bekleme süresi kadar askıya alır.
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort(): void {
      clearTimeout(timer);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Retry-After başlığını saniye cinsinden bekleme süresine çevirir (sayı veya HTTP tarih formatı).
export function parseRetryAfterSec(headerVal: string | null | undefined): number {
  const raw = String(headerVal ?? '').trim();
  if (!raw) {
    return 0;
  }
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0) {
    return n;
  }
  const when = Date.parse(raw);
  if (Number.isFinite(when)) {
    return Math.max(0, Math.ceil((when - Date.now()) / 1_000));
  }
  return 0;
}

// Retry-After veya üstel backoff + jitter ile bir sonraki deneme öncesi bekleme süresini hesaplar.
export function computeRetryWaitMs(
  attempt: number,
  retryAfterSec: number,
  baseMs: number,
  maxMs: number,
): number {
  if (retryAfterSec > 0) {
    return Math.min(maxMs, retryAfterSec * 1_000);
  }
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(maxMs, baseMs * 2 ** attempt) + jitter;
}

/**
 * A server that asks for a longer pause than the provider's backoff budget (e.g. a
 * daily quota resetting hours later) will refuse an earlier retry too: give up now
 * instead of sleeping for the capped time and spending another request.
 */
export function retryAfterExceedsBudget(retryAfterSec: number, maxMs: number): boolean {
  return retryAfterSec * 1_000 > maxMs;
}

// HTTP yanıt kodunun yeniden deneme gerektirip gerektirmediğini belirler (varsayılan: 429 ve 5xx).
export function shouldRetryHttpStatus(
  status: number,
  retryOn?: RetryConfig['retryOnStatus'],
): boolean {
  const st = Number(status) || 0;
  if (typeof retryOn === 'function') {
    return retryOn(st);
  }
  if (Array.isArray(retryOn)) {
    return retryOn.includes(st);
  }
  return st === 429 || (st >= 500 && st <= 599);
}

export interface FetchRetryResult {
  response: Response;
  text: string;
}

/**
 * Ports `fetch-retry.js`: retries on 429/5xx with Retry-After and exponential backoff.
 */
// 429/5xx yanıtlarında Retry-After ve üstel backoff ile yeniden deneme yapar.
export async function fetchWithRetry(
  requestFn: () => Promise<FetchRetryResult>,
  config: RetryConfig,
  signal?: AbortSignal,
): Promise<FetchRetryResult> {
  const maxAttempts = config.maxAttempts > 0 ? config.maxAttempts : 3;
  let last: FetchRetryResult | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    last = await requestFn();
    const { response } = last;
    if (
      !shouldRetryHttpStatus(response.status, config.retryOnStatus) ||
      attempt + 1 >= maxAttempts
    ) {
      return last;
    }

    const retryAfterSec = parseRetryAfterSec(response.headers.get('Retry-After'));
    if (retryAfterExceedsBudget(retryAfterSec, config.backoffMaxMs)) {
      return last;
    }
    const waitMs = computeRetryWaitMs(
      attempt,
      retryAfterSec,
      config.backoffBaseMs,
      config.backoffMaxMs,
    );
    await sleep(waitMs, signal);
  }

  return last!;
}

export interface KyFetchRetryResult {
  response: KyResponse;
  text: string;
}

/** Shared ky instance without built-in retry (handled explicitly in kyFetchWithRetry). */
export const httpClient = ky.create({
  retry: 0,
  throwHttpErrors: false,
});

// ky ile HTTP isteği atar; geçici hatalarda yapılandırılmış retry politikası uygular.
export async function kyFetchWithRetry(
  url: string | URL,
  options: KyOptions | undefined,
  config: RetryConfig,
  runAttempt: AttemptRunner = runDirect,
): Promise<KyFetchRetryResult> {
  const maxAttempts = config.maxAttempts > 0 ? config.maxAttempts : 3;
  let last: KyFetchRetryResult | null = null;
  const signal = options?.signal;
  let waitedMs = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    // httpClient: throwHttpErrors=false — 404/4xx response olarak döner (VT not-found vb.).
    last = await runAttempt(async () => {
      const response = await httpClient(url, options);
      const text = await readProviderResponseText(response, signal);
      return { response, text };
    });
    const { response } = last;

    if (
      !shouldRetryHttpStatus(response.status, config.retryOnStatus) ||
      attempt + 1 >= maxAttempts
    ) {
      return last;
    }

    const retryAfterSec = parseRetryAfterSec(response.headers.get('Retry-After'));
    if (retryAfterExceedsBudget(retryAfterSec, config.backoffMaxMs)) {
      return last;
    }
    const waitMs = computeRetryWaitMs(
      attempt,
      retryAfterSec,
      config.backoffBaseMs,
      config.backoffMaxMs,
    );
    if (waitedMs + waitMs > MAX_TOTAL_RETRY_WAIT_MS) {
      return last;
    }
    waitedMs += waitMs;
    await sleep(waitMs, signal ?? undefined);
  }

  return last!;
}

// Belirtilen entegrasyon için retry yapılandırmasını döndürür.
export function getRetryConfigForIntegration(id: IntegrationId): RetryConfig {
  return (
    RETRY_CONFIGS[id] ?? {
      maxAttempts: 2,
      backoffBaseMs: 2_000,
      backoffMaxMs: 8_000,
    }
  );
}

// Entegrasyona özel retry politikasıyla ky HTTP isteği gönderir.
export async function integrationFetchWithRetry(
  id: IntegrationId,
  url: string | URL,
  options?: KyOptions,
  runAttempt?: AttemptRunner,
  retry = true,
): Promise<KyFetchRetryResult> {
  const config = getRetryConfigForIntegration(id);
  return kyFetchWithRetry(url, options, retry ? config : { ...config, maxAttempts: 1 }, runAttempt);
}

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
  /** ky timeout (ms). Defaults to the catalog `httpTimeoutMs` (ky's own default is 10 s). */
  timeoutMs?: number;
  /** false ise çağıran zaten throttle içinde. Varsayılan true. */
  useThrottle?: boolean;
  /** Optional PQueue priority (interactive > batch). Falls back to signal-bound priority. */
  priority?: number;
  /** Optional for keyless calls; authenticated requests always reject redirects. */
  redirect?: 'error';
  /**
   * false: the outcome does not feed provider health. For optional secondary
   * endpoints with their own quota, whose failure must not skip the whole provider.
   */
  trackHealth?: boolean;
  /** false: one attempt only. For optional calls not worth more quota or waiting. */
  retry?: false;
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
 * Neutral HTTP facade — feeds and integrations both import from here (no cross-import).
 */
export async function integrationRequest<T = unknown>(
  opts: IntegrationRequestOptions,
): Promise<IntegrationRequestResult<T>> {
  // Bind a vault credential to its provider origin before attaching any header.
  if (opts.authHeader?.value) {
    const target = new URL(opts.url);
    if (target.protocol !== 'https:' || target.username || target.password ||
      !getCatalogEntry(opts.id)?.origins.includes(target.origin)) {
      throw new Error('Invalid authenticated provider endpoint');
    }
  }
  const priority =
    opts.priority ?? peekThrottlePriority(opts.signal);
  // Each attempt (including retries) takes its own rate-limiter slot.
  const runAttempt: AttemptRunner = opts.useThrottle === false
    ? runDirect
    : (attempt) => throttle(opts.id, attempt, { signal: opts.signal, priority });
  const timeoutMs = opts.timeoutMs ?? getCatalogEntry(opts.id)?.httpTimeoutMs;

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
    ...(opts.authHeader?.value || opts.redirect ? { redirect: 'error' as const } : {}),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  };
  if (timeoutMs != null && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    kyOpts.timeout = timeoutMs;
  }
  let fetched: KyFetchRetryResult;
  try {
    fetched = await integrationFetchWithRetry(opts.id, opts.url, kyOpts, runAttempt, opts.retry !== false);
  } catch (error) {
    // ky errors retain Request/options (including auth); never forward that object.
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' && opts.trackHealth !== false) {
      recordProviderTimeout(opts.id);
    }
    const safe = new Error(name === 'TimeoutError' ? 'Provider request timed out' :
      name === 'AbortError' ? 'Provider request aborted' : 'Provider request failed');
    safe.name = name === 'TimeoutError' || name === 'AbortError' ? name : 'Error';
    throw safe;
  }
  const { response } = fetched;
  recordProviderResponse(opts.id);
  if (response.ok && opts.trackHealth !== false) {
    recordProviderRecovered(opts.id);
  }
  if (!response.ok && opts.trackHealth !== false) {
    markProviderDegradedFromHttpStatus(
      opts.id,
      response.status,
      parseRetryAfterSec(response.headers.get('retry-after')),
    );
  }
  // An upstream error may echo a submitted credential in its body.
  const text = !response.ok && opts.authHeader?.value
    ? fetched.text.split(opts.authHeader.value).join('[REDACTED]') : fetched.text;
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
}
