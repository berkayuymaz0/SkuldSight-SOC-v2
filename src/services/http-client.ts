// Entegrasyon HTTP istekleri için retry, backoff ve paylaşımlı ky istemcisi.

import ky, { type KyResponse, type Options as KyOptions } from 'ky';

import { RETRY_CONFIGS } from './rate-limiter/configs';
import type { IntegrationId, RetryConfig } from './rate-limiter/types';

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
    return retryAfterSec * 1_000;
  }
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(maxMs, baseMs * 2 ** attempt) + jitter;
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

    const waitMs = computeRetryWaitMs(
      attempt,
      parseRetryAfterSec(response.headers.get('Retry-After')),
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

// ky ile HTTP isteği atar; geçici hatalarda yapılandırılmış retry politikası uygular.
export async function kyFetchWithRetry(
  url: string | URL,
  options: KyOptions | undefined,
  config: RetryConfig,
): Promise<KyFetchRetryResult> {
  const maxAttempts = config.maxAttempts > 0 ? config.maxAttempts : 3;
  let last: KyFetchRetryResult | null = null;
  const signal = options?.signal;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    const response = await ky(url, options);
    const text = await response.text();
    last = { response, text };

    if (
      !shouldRetryHttpStatus(response.status, config.retryOnStatus) ||
      attempt + 1 >= maxAttempts
    ) {
      return last;
    }

    const waitMs = computeRetryWaitMs(
      attempt,
      parseRetryAfterSec(response.headers.get('Retry-After')),
      config.backoffBaseMs,
      config.backoffMaxMs,
    );
    await sleep(waitMs, signal ?? undefined);
  }

  return last!;
}

/** Shared ky instance without built-in retry (handled explicitly above). */
export const httpClient = ky.create({
  retry: 0,
  throwHttpErrors: false,
});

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
): Promise<KyFetchRetryResult> {
  return kyFetchWithRetry(url, options, getRetryConfigForIntegration(id));
}
