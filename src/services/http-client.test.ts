// http-client retry yardımcıları birim testleri.

import { describe, expect, it, vi } from 'vitest';

import {
  computeRetryWaitMs,
  fetchWithRetry,
  parseRetryAfterSec,
  shouldRetryHttpStatus,
} from './http-client';

describe('parseRetryAfterSec', () => {
  it('parses numeric seconds', () => {
    expect(parseRetryAfterSec('3')).toBe(3);
    expect(parseRetryAfterSec('')).toBe(0);
  });
});

describe('shouldRetryHttpStatus', () => {
  it('retries 429 and 5xx by default', () => {
    expect(shouldRetryHttpStatus(429)).toBe(true);
    expect(shouldRetryHttpStatus(503)).toBe(true);
    expect(shouldRetryHttpStatus(400)).toBe(false);
  });
});

describe('computeRetryWaitMs', () => {
  it('caps an excessive or overflowing Retry-After at the provider backoff budget', () => {
    expect(computeRetryWaitMs(0, 1e20, 100, 10_000)).toBe(10_000);
    expect(computeRetryWaitMs(0, Number.MAX_VALUE, 100, 10_000)).toBe(10_000);
  });
  it('prefers Retry-After seconds', () => {
    expect(computeRetryWaitMs(0, 2, 100, 10_000)).toBe(2000);
  });
});

describe('fetchWithRetry', () => {
  it('retries on 429 then returns success', async () => {
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => {
      fn();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);

    let calls = 0;
    const result = await fetchWithRetry(
      async () => {
        calls += 1;
        if (calls === 1) {
          return {
            response: new Response('', { status: 429, headers: { 'Retry-After': '0' } }),
            text: '',
          };
        }
        return {
          response: new Response('ok', { status: 200 }),
          text: 'ok',
        };
      },
      { maxAttempts: 3, backoffBaseMs: 1, backoffMaxMs: 10 },
    );

    expect(calls).toBe(2);
    expect(result.response.status).toBe(200);
    expect(result.text).toBe('ok');
    vi.restoreAllMocks();
  });
});
