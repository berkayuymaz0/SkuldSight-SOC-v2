import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { runConnectionCheck } from './connection-check';
import { clearProviderHealthForTests, isProviderDegraded } from './integrations/provider-health';
import { readNetworkStats, resetNetworkStatsForTests } from './integrations/network-stats';
import { INTEGRATION_CATALOG } from '@/shared/integrations/catalog';

const only = (...ids: string[]) =>
  Object.fromEntries(INTEGRATION_CATALOG.map(({ id }) => [id, ids.includes(id)]));

beforeEach(() => {
  vi.useFakeTimers();
  clearProviderHealthForTests();
  resetNetworkStatsForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('asks enabled sources three times, without a key, and leaves health and counters alone', async () => {
  let vtCalls = 0;
  const requests: Request[] = [];
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    requests.push(request);
    if (request.url.includes('otx')) return new Response('<html>Blocked</html>', { status: 403 });
    if (request.url.includes('virustotal') && ++vtCalls === 2) throw new TypeError('Failed to fetch');
    if (request.url.includes('usom') || request.url.includes('siber')) return new Response('{}', { status: 503 });
    return new Response('{"error":"no key"}', { status: 401 });
  }));
  const first = runConnectionCheck(only('vt', 'otx', 'usom'));
  expect(runConnectionCheck(only('vt'))).toBe(first);
  await vi.advanceTimersByTimeAsync(60_000);
  const { probes } = await first;

  expect(Object.fromEntries(probes.map(({ id, outcomes }) => [id, outcomes]))).toEqual({
    vt: ['ok', 'dropped', 'ok'],
    otx: ['page', 'page', 'page'],
    usom: ['serverError', 'serverError', 'serverError'],
  });
  expect(probes.find(({ id }) => id === 'otx')?.medianMs).toBeNull();
  expect(requests).toHaveLength(9);
  for (const request of requests) {
    expect(request.cache).toBe('no-store');
    for (const header of ['x-apikey', 'key', 'api-key', 'auth-key', 'x-otx-api-key', 'authorization']) {
      expect(request.headers.has(header)).toBe(false);
    }
  }
  expect(isProviderDegraded('usom')).toBe(false);
  expect(await readNetworkStats()).toEqual({});
});

it('every catalog test address belongs to that source', () => {
  for (const { id, check, origins } of INTEGRATION_CATALOG) {
    expect(origins, id).toContain(new URL(check.url).origin);
  }
});
