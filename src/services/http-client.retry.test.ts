// Retry ↔ rate limiter etkileşimi ve toplam bekleme üst sınırı.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearProviderHealthForTests, isProviderDegraded } from './integrations/provider-health';
import { integrationRequest, kyFetchWithRetry, MAX_TOTAL_RETRY_WAIT_MS, type AttemptRunner } from './http-client';

afterEach(() => vi.unstubAllGlobals());

function countingRunner(): { run: AttemptRunner; calls: () => number } {
  let calls = 0;
  const run: AttemptRunner = (attempt) => {
    calls += 1;
    return attempt();
  };
  return { run, calls: () => calls };
}

describe('kyFetchWithRetry', () => {
  it('runs every attempt, retries included, through the attempt runner (rate limiter)', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const runner = countingRunner();

    const result = await kyFetchWithRetry(
      'https://example.test/api',
      undefined,
      { maxAttempts: 3, backoffBaseMs: 1, backoffMaxMs: 2 },
      runner.run,
    );

    expect(result.response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(runner.calls()).toBe(3);
  });

  it('returns the last response instead of sleeping past the total retry budget', async () => {
    const retryAfterSec = Math.ceil(MAX_TOTAL_RETRY_WAIT_MS / 1000) + 5;
    const fetchMock = vi.fn(async () => new Response('{}', {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSec) },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const started = Date.now();

    const result = await kyFetchWithRetry(
      'https://example.test/api',
      undefined,
      { maxAttempts: 3, backoffBaseMs: 16_000, backoffMaxMs: 60_000 },
    );

    expect(result.response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('does not retry early when Retry-After exceeds the provider backoff budget', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 429, headers: { 'Retry-After': '29241' } }));
    vi.stubGlobal('fetch', fetchMock);
    const started = Date.now();
    const result = await kyFetchWithRetry('https://example.test/api', undefined,
      { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 8_000 });
    expect(result.response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe('integrationRequest provider health', () => {
  it('skips health tracking only when trackHealth is false', async () => {
    clearProviderHealthForTests();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429, headers: { 'Retry-After': '29241' } })));
    const base = { id: 'abuse' as const, url: 'https://api.abuseipdb.com/api/v2/reports', useThrottle: false };
    await integrationRequest({ ...base, trackHealth: false });
    expect(isProviderDegraded('abuse')).toBe(false);
    await integrationRequest(base);
    expect(isProviderDegraded('abuse')).toBe(true);
    clearProviderHealthForTests();
  });
});
