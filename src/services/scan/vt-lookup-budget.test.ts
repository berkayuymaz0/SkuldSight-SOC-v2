// VT lookup, gerçek HTTP katmanı ve hız sınırlayıcıyla: süre bütçesi, erken karar, URL gönderimi.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/storage', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  storageGet: vi.fn(async () => ({})),
  storageSet: vi.fn(async () => {}),
  getStoredApiKeyState: vi.fn(async () => ({ key: 'test-key', expired: false })),
}));

import type { IntegrationLookupResult } from '@/core/integrations';
import { clearProviderHealthForTests, isProviderDegraded } from '@/services/integrations/provider-health';
import { ensurePluginsRegistered } from '@/services/integrations/register-all';
import { getPlugins } from '@/services/integrations/registry';
import { applyRateLimitConfig, DEFAULT_RATE_LIMITS, resetRateLimiterForTests } from '@/services/rate-limiter';
import { encodeScanResult } from '@/messaging/port-encode';
import { isPeerPending } from '@/shared/scan/peer-status';
import { decideSingleScanPortMessage, type SingleScanPortIncoming } from '@/shared/scan/port-session-reducer';

import { runPeerLookupsStreaming, type PeerStreamProgress } from './fan-out';
import { toRunResult, toWireScanPayload } from './wire';

type Reply = (path: string, method: string) => Response | Promise<Response>;

const HASH = 'a'.repeat(64);
const STATS = { malicious: 12, suspicious: 1, undetected: 5, harmless: 50 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const report = (type: string, id: string) =>
  json({ data: { type, id, attributes: { last_analysis_stats: STATS } } });
const notFound = () => json({ error: { code: 'NotFoundError', message: 'x' } }, 404);
const isExtra = (path: string) => /contacted_|communicating_|resolutions|behaviours/.test(path);

let clock = 1_800_000_000_000;
let requests: string[] = [];

function stubVt(reply: Reply): void {
  requests = [];
  vi.stubGlobal('fetch', vi.fn(async (req: Request) => {
    const path = new URL(req.url).pathname.replace('/api/v3', '');
    requests.push(`${req.method} ${path}`);
    return reply(path, req.method);
  }));
}

async function scan(kind: 'domain' | 'file' | 'url', value: string, opts: object = {}) {
  const start = Date.now();
  const progress: Array<{ at: number } & PeerStreamProgress> = [];
  let vt: IntegrationLookupResult | undefined;
  let doneAt = -1;
  void runPeerLookupsStreaming(
    { kind, value },
    {
      enabledMap: Object.fromEntries(getPlugins().map((p) => [p.id, p.id === 'vt'])),
      ignoreProviderHealth: true,
      settings: {
        scanFullUrls: true,
        scanFlags: { relPreview: true, relSecondary: true, engineBreakdown: false, mitre: true },
      },
      ...opts,
    },
    (p) => { progress.push({ ...p, at: Math.round((Date.now() - start) / 1000) }); },
  ).then((r) => {
    vt = r.byIntegration.vt;
    doneAt = Math.round((Date.now() - start) / 1000);
  });
  for (let i = 0; i < 300 && doneAt < 0; i++) await vi.advanceTimersByTimeAsync(1_000);
  return { vt, doneAt, progress, detail: vt?.data?.detail as Record<string, unknown> | undefined };
}

describe('VT lookup time budget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // The limiter keeps its last-run time across tests: move the clock on.
    vi.setSystemTime((clock += 3_600_000));
    resetRateLimiterForTests();
    applyRateLimitConfig(DEFAULT_RATE_LIMITS);
    clearProviderHealthForTests();
    ensurePluginsRegistered();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the verdict when optional requests do not fit the 45 s peer deadline', async () => {
    stubVt((path) => (isExtra(path) ? json({ data: [] }) : report('file', HASH)));
    const { vt, doneAt, detail } = await scan('file', HASH, { skipPolling: true });
    expect(vt?.status).toBe('ok');
    expect(detail?.stats).toMatchObject({ malicious: 12 });
    expect(doneAt).toBeLessThan(45);
  });

  it('publishes the verdict before the optional requests and stays pending until they end', async () => {
    stubVt((path) => (isExtra(path) ? json({ data: [] }) : report('domain', 'evil.com')));
    const { progress, doneAt, detail } = await scan('domain', 'evil.com');
    const early = progress.find((p) => p.accumulated.byIntegration.vt);
    expect(early?.at).toBe(0);
    expect(early?.pendingIds).toEqual(['vt']);
    expect(early?.accumulated.byIntegration.vt?.data?.signals).toMatchObject({ threatLevel: 'malicious' });
    expect(doneAt).toBe(32);
    // Over the port: the client shows the VT card and keeps waiting for the rest.
    const pendingPeers = early!.pendingIds;
    const run = toRunResult(early!.accumulated, { pendingPeers, asyncPeersPending: true });
    const message = encodeScanResult({ result: toWireScanPayload(run), phase: 'partial', pendingPeers });
    const decision = decideSingleScanPortMessage(message as SingleScanPortIncoming);
    expect(decision.kind).toBe('apply_wait');
    const shown = 'result' in decision ? decision.result : null;
    expect(shown).toMatchObject({ threatLevel: 'malicious' });
    expect(isPeerPending(shown, 'vt')).toBe(false);
    expect(progress.at(-1)?.pendingIds).toEqual([]);
    expect(detail?.relationshipPreview).toBeDefined();
  });

  it('sends no early result when there is nothing optional to wait for', async () => {
    stubVt(() => report('domain', 'evil.com'));
    const { progress } = await scan('domain', 'evil.com', { skipExtras: true });
    expect(progress.map((p) => p.pendingIds)).toEqual([['vt'], []]);
  });

  it('stops optional requests after the first 429 without retrying', async () => {
    stubVt((path) => (isExtra(path) ? json({ error: { code: 'QuotaExceededError' } }, 429) : report('domain', 'evil.com')));
    const { vt, detail } = await scan('domain', 'evil.com');
    expect(vt?.status).toBe('ok');
    expect(requests).toHaveLength(2);
    expect(detail?.relationshipPreview).toMatchObject({ errorKey: 'errorVtRateLimit' });
    // The quota is shared with the main lookup, so this one does count.
    expect(isProviderDegraded('vt')).toBe(true);
  });

  it('does not mark VT degraded when only an optional endpoint fails', async () => {
    stubVt((path) => (isExtra(path) ? json({}, 503) : report('domain', 'evil.com')));
    expect((await scan('domain', 'evil.com')).vt?.status).toBe('ok');
    expect(requests).toHaveLength(3);
    expect(isProviderDegraded('vt')).toBe(false);
  });

  it('does not submit an unknown URL when polling is off (batch)', async () => {
    stubVt(notFound);
    const { detail } = await scan('url', 'https://evil.com/a', { skipPolling: true, skipExtras: true });
    expect(detail).toMatchObject({ vtNotFound: true });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatch(/^GET /);
  });

  it('submits an unknown URL once and reads the report when the analysis completes', async () => {
    let submitted = false;
    stubVt((path, method) => {
      if (method === 'POST') { submitted = true; return json({ data: { type: 'analysis', id: 'u-1' } }); }
      if (path.startsWith('/analyses/')) return json({ data: { attributes: { status: 'completed' } } });
      return submitted ? report('url', 'x') : notFound();
    });
    const { detail } = await scan('url', 'https://evil.com/a', { skipExtras: false });
    expect(detail?.stats).toMatchObject({ malicious: 12 });
    expect(requests.filter((r) => r.startsWith('POST'))).toHaveLength(1);
  });

  it('says the analysis is still running instead of a generic timeout', async () => {
    stubVt((path, method) => {
      if (method === 'POST') return json({ data: { type: 'analysis', id: 'u-1' } });
      return path.startsWith('/analyses/') ? json({ data: { attributes: { status: 'queued' } } }) : notFound();
    });
    const { vt, doneAt } = await scan('url', 'https://evil.com/a');
    expect(vt).toMatchObject({ status: 'error', errorKey: 'errorVtAnalysisPending' });
    expect(doneAt).toBeLessThan(180);
  });
});
