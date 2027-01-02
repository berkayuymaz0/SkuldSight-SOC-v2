// Kurum vekilinin engelleme sayfası hiçbir kaynakta "kayıt yok" veya "anahtar geçersiz" gibi okunmamalı.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/rate-limiter', async (original) => ({
  ...(await original<object>()),
  throttle: (_id: string, run: () => Promise<unknown>) => run(),
}));
vi.mock('@/services/storage', async (original) => ({
  ...(await original<object>()),
  getStoredApiKeyState: async () => ({ key: 'k'.repeat(64), expired: false }),
}));

import { enrichAbuseForIp } from './abuse/abuse';
import { queryAbusech } from './abusech/client';
import { keylessGet } from './keyless/client';
import { queryOtx } from './otx/client';
import { clearProviderHealthForTests } from './provider-health';
import { submitUrlscanScan } from './urlscan';
import { searchUrlscan } from './urlscan/urlscan';
import { lookupUsomForIoc } from './usom/lookup';
import { lookupVt } from './vt/lookup';

const lookups: Record<string, () => Promise<unknown>> = {
  vt: () => lookupVt({ detected: { kind: 'domain', value: 'example.org' }, vt: { skipExtras: true, skipPolling: true }, settings: {} }),
  abuse: () => enrichAbuseForIp('8.8.8.8'),
  urlhaus: () => queryAbusech('urlhaus', 'example.org', 'domain', 'key'),
  otx: () => queryOtx('example.org', 'domain', 'key'),
  usom: () => lookupUsomForIoc('example.org', 'domain'),
  urlscan: () => searchUrlscan('example.org', 'domain', 'key'),
  internetdb: () => keylessGet('internetdb', 'https://internetdb.shodan.io/8.8.8.8'),
};
const keyOf = async (run: () => Promise<unknown>) => {
  const result = await run().catch((error: unknown) => error);
  return (result as { errorKey?: string } | null)?.errorKey;
};
const answer = (status: number, body: string, type: string) => vi.stubGlobal('fetch', vi.fn(async () =>
  new Response(body, { status, headers: { 'Content-Type': type } })));

beforeEach(() => clearProviderHealthForTests());
afterEach(() => vi.unstubAllGlobals());

describe.each(Object.keys(lookups))('%s', (id) => {
  it.each([200, 403, 404])('names the network when a web page answers with HTTP %i', async (status) => {
    answer(status, '<html><body>Access denied by policy</body></html>', 'text/html');
    expect(await keyOf(lookups[id]!)).toBe('errorNetworkPage');
  });
  it('names the proxy on 407', async () => {
    answer(407, '', 'text/plain');
    expect(await keyOf(lookups[id]!)).toBe('errorNetworkProxyAuth');
  });
  it('still reports a refusal by the source itself', async () => {
    answer(403, '{"error":"forbidden"}', 'application/json');
    const key = await keyOf(lookups[id]!);
    expect(key).toBeTruthy();
    expect(key).not.toMatch(/^errorNetwork/);
  });
});

it('a dropped urlscan submission is never sent twice', async () => {
  const fetchMock = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
  vi.stubGlobal('fetch', fetchMock);
  await submitUrlscanScan('https://example.org/', 'url');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
