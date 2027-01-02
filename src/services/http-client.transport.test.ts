// Kısa ağ kopmaları: tek yeniden deneme, sınırları ve kullanıcıya dönen neden.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { integrationRequest } from './http-client';
import { lookupKeyless } from './integrations/keyless/lookup';
import { clearProviderHealthForTests, isProviderDegraded } from './integrations/provider-health';
import { readNetworkStats, resetNetworkStatsForTests } from './integrations/network-stats';

const usom = { id: 'usom' as const, url: 'https://siberguvenlik.gov.tr/api/address/index', useThrottle: false };
const vt = { id: 'vt' as const, url: 'https://www.virustotal.com/api/v3/urls', useThrottle: false };
const drop = () => Promise.reject(new TypeError('Failed to fetch'));
const json = (body = '{"ok":true}', status = 200) =>
  Promise.resolve(new Response(body, { status, headers: { 'Content-Type': 'application/json' } }));
const page = (status: number) =>
  Promise.resolve(new Response('<!DOCTYPE html><title>Blocked</title>', { status, headers: { 'Content-Type': 'text/html' } }));

function stubFetch(...answers: Array<() => Promise<Response>>) {
  let call = 0;
  const mock = vi.fn(() => answers[Math.min(call++, answers.length - 1)]!());
  vi.stubGlobal('fetch', mock);
  return mock;
}

async function settle<T>(promise: Promise<T>): Promise<{ value?: T; error?: Error & { errorKey?: string } }> {
  const settled = promise.then((value) => ({ value }), (error) => ({ error }));
  await vi.advanceTimersByTimeAsync(60_000);
  return settled;
}

beforeEach(() => {
  vi.useFakeTimers();
  clearProviderHealthForTests();
  resetNetworkStatsForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearProviderHealthForTests();
});

describe('dropped connections', () => {
  it('are retried once and then succeed', async () => {
    const fetchMock = stubFetch(drop, json);
    const { value } = await settle(integrationRequest(usom));
    expect(value?.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await readNetworkStats()).usom).toMatchObject({ ok: 1, retried: 1 });
  });

  it('fail after the second drop with a network reason', async () => {
    const fetchMock = stubFetch(drop);
    const { error } = await settle(integrationRequest(usom));
    expect(error?.errorKey).toBe('errorNetworkFailed');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await readNetworkStats()).usom).toMatchObject({ dropped: 1 });
  });

  it('are not retried when a repeat could submit twice, or when retry is off', async () => {
    let fetchMock = stubFetch(drop);
    await settle(integrationRequest({ ...vt, method: 'POST', body: 'url=x', repeatable: false }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock = stubFetch(drop);
    await settle(integrationRequest({ ...usom, retry: false }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('are not retried after the caller cancelled', async () => {
    const abort = new AbortController();
    const fetchMock = stubFetch(() => { abort.abort(); return drop(); });
    const { error } = await settle(integrationRequest({ ...usom, signal: abort.signal }));
    expect(error).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await readNetworkStats()).usom).toBeUndefined();
  });
});

describe('timeouts', () => {
  const hang = () => new Promise<Response>(() => {});
  it('are retried once for short timeouts only', async () => {
    let fetchMock = stubFetch(hang, json);
    expect((await settle(integrationRequest(usom))).value?.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock = stubFetch(hang);
    expect((await settle(integrationRequest(vt))).error?.name).toBe('TimeoutError');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('answers that do not come from the provider', () => {
  it.each([200, 403, 404])('reports a web page with HTTP %i as such', async (status) => {
    stubFetch(() => page(status));
    const { error } = await settle(integrationRequest(usom));
    expect(error?.errorKey).toBe('errorNetworkPage');
  });

  it('passes the real Layer3 HTML response through transport and keeps the Open score separate', async () => {
    const ip = '46.106.175.221';
    const report = `<!DOCTYPE html><html><head>
      <link rel="canonical" href="https://layer3intel.com/context/${ip}"></head>
      <body><main><dl><dt>Type</dt><dd>Mobile</dd>
      <dt>Risk</dt><dd><div><span><strong>38</strong><span> / 100 · </span>Former residential proxy exit</span></div>
      <div>live residential-proxy score</div></dd></dl></main></body></html>`;
    const fetchMock = stubFetch(
      () => json(JSON.stringify({ ip, type: 'mobile', risk: { score: 10, level: 'low' } })),
      () => Promise.resolve(new Response(report, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })),
    );
    const { value } = await settle(lookupKeyless('layer3intel', { detected: { kind: 'ip', value: ip } }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(value).toMatchObject({ status: 'ok', data: { detail: {
      score: 10, reportScore: 38, proxyScore: 38, residentialProxy: false,
    } } });
  });

  it('still rejects blocked HTML responses and HTML on the Layer3 JSON endpoint', async () => {
    const layer3 = { id: 'layer3intel' as const, url: 'https://layer3intel.com/context/46.106.175.221', useThrottle: false };
    stubFetch(() => page(403));
    expect((await settle(integrationRequest({ ...layer3, responseType: 'html' }))).error?.errorKey).toBe('errorNetworkPage');
    stubFetch(() => page(200));
    expect((await settle(integrationRequest({ ...layer3, url: 'https://api.layer3intel.com/open/46.106.175.221' }))).error?.errorKey)
      .toBe('errorNetworkPage');
  });

  it('reports a web page for text requests too', async () => {
    stubFetch(() => page(200));
    const { error } = await settle(integrationRequest({ ...usom, responseType: 'text' }));
    expect(error?.errorKey).toBe('errorNetworkPage');
  });

  it('reports 407 as a proxy sign-in', async () => {
    // As Chrome does: the status arrives, reading the body fails.
    const body = () => new ReadableStream({ pull: (stream) => stream.error(new TypeError('Failed to fetch')) });
    const fetchMock = stubFetch(() => Promise.resolve(new Response(body(), { status: 407 })));
    const { error } = await settle(integrationRequest(usom));
    expect(error?.errorKey).toBe('errorNetworkProxyAuth');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps real provider answers and server errors as they were', async () => {
    for (const status of [401, 403, 404]) {
      stubFetch(() => json('{"error":"x"}', status));
      expect((await settle(integrationRequest(usom))).value?.status).toBe(status);
    }
    stubFetch(() => page(503));
    expect((await settle(integrationRequest(usom))).value?.status).toBe(503);
  });
});

describe('one bad moment', () => {
  it('does not switch a source off; three failures in a row do', async () => {
    stubFetch(() => json('{}', 503));
    await settle(integrationRequest(usom));
    await settle(integrationRequest(usom));
    expect(isProviderDegraded('usom')).toBe(false);
    const last = integrationRequest(usom);
    await vi.advanceTimersByTimeAsync(10_000);
    await last;
    expect(isProviderDegraded('usom')).toBe(true);
  });

  it('retries a gateway error from abuse.ch', async () => {
    const fetchMock = stubFetch(() => json('{}', 502), json);
    const { value } = await settle(integrationRequest({ id: 'urlhaus', url: 'https://urlhaus-api.abuse.ch/v1/host/', method: 'POST', useThrottle: false }));
    expect(value?.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
