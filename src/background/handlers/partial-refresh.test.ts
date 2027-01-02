// Tek peer retry + VT yeniden analizi: gerçek handler, fan-out, cache ve depolama ile.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import type { IntegrationLookupResult } from '@/core/integrations';
import type { LookupContext } from '@/services/integrations/types';

const vtFetch = vi.fn();
const pollVtAnalysis = vi.fn();
vi.mock('@/services/integrations/vt', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/integrations/vt')>()),
  vtFetch: (...args: unknown[]) => vtFetch(...args),
  pollVtAnalysis: (...args: unknown[]) => pollVtAnalysis(...args),
}));

import { getPlugins } from '@/services/integrations/registry';
import { clearScanCache, handleScanInputStreaming } from '@/services/scan';
import { CONTEXT_SCAN_RESULT_KEY } from '@/services/settings/uimode';
import { ANALYTICS_KEY } from '@/services/analytics';
import { RECENT_HISTORY_KEY, storageSet } from '@/services/storage';
import type { RecentHistoryItem, ScanPayload } from '@/shared/scan/legacy-payload';
import type { ScanPresentationView } from '@/shared/scan/presentation';
import { PEER_LOOKUP_TIMEOUT_MS, VT_PEER_LOOKUP_TIMEOUT_MS } from '@/shared/scan/timeouts';
import { STORAGE_KEYS } from '@/shared/storage-keys';

import { registerScanMessageHandlers } from './scan-message-handlers';

type Handler = (data: unknown) => Promise<Record<string, unknown>>;
type Lookup = (ctx: LookupContext) => Promise<IntegrationLookupResult>;

const IP = '8.8.8.8';
const handlers = new Map<string, Handler>();
const calls: Array<{ id: string; ctx: LookupContext }> = [];
let behaviour: Record<string, Lookup> = {};

const ok = (id: string, threatLevel: string, detail: Record<string, unknown> = {}): Lookup =>
  async () => ({ integrationId: id, status: 'ok', data: { signals: { threatLevel }, detail } }) as IntegrationLookupResult;
const fail = (id: string): Lookup =>
  async () => ({ integrationId: id, status: 'error', errorKey: 'errorPeerTimeout', error: 'timeout' });
const retry = (integrationId: string, ioc = IP, iocKind = 'ip') =>
  handlers.get('RUN_INTEGRATION_LOOKUP')!({ integrationId, ioc, iocKind });

async function stored<T>(key: string): Promise<T> {
  return (await chrome.storage.local.get(key))[key] as T;
}
const history = () => stored<RecentHistoryItem[]>(RECENT_HISTORY_KEY);
const slot = () =>
  stored<{ refreshed?: boolean; payload: ScanPayload & { presentation: ScanPresentationView } }>(CONTEXT_SCAN_RESULT_KEY);
const statusOf = (view: ScanPresentationView | undefined, id: string) =>
  view?.cards.find((card) => card.id === id)?.status;

describe('partial refresh', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    clearScanCache();
    vtFetch.mockReset().mockResolvedValue({ data: { id: 'analysis-1' } });
    pollVtAnalysis.mockReset().mockResolvedValue({ ok: true, status: 'completed' });
    registerScanMessageHandlers(((name: string, fn: Handler) => handlers.set(name, fn)) as never);
    calls.length = 0;
    behaviour = {};
    for (const plugin of getPlugins()) {
      plugin.lookup = async (ctx) => {
        calls.push({ id: plugin.id, ctx });
        return (behaviour[plugin.id] ?? ok(plugin.id, 'clean'))(ctx);
      };
    }
  });

  it('asks the retried provider with the active scan profile', async () => {
    await storageSet({ [STORAGE_KEYS.scanPreset]: 'analyst' });
    await handleScanInputStreaming(IP, 'popup', { bypassCache: true });
    const original = calls.find((call) => call.id === 'abuse')!.ctx.settings;
    calls.length = 0;
    await retry('abuse');
    expect(calls).toHaveLength(1);
    expect(original?.scanPreset).toBeTruthy();
    expect(calls[0]!.ctx.settings).toEqual(original);
  });

  it('strips URL secrets on retry unless full URLs are allowed', async () => {
    const url = 'https://example.com/a?token=SECRET#x';
    await retry('urlhaus', url, 'url');
    expect(calls[0]!.ctx.detected.value).not.toContain('SECRET');
    await storageSet({ [STORAGE_KEYS.scanFullUrls]: true });
    await retry('urlhaus', url, 'url');
    expect(calls[1]!.ctx.detected.value).toContain('SECRET');
  });

  it('a successful retry updates history, the last-result slot and the cache in place', async () => {
    behaviour.abuse = fail('abuse');
    await handleScanInputStreaming(IP, 'popup', { bypassCache: true });
    await handleScanInputStreaming('9.9.9.9', 'context', {});
    await handleScanInputStreaming(IP, 'content', { skipPersist: true });
    const before = await history();
    const statsBefore = await stored(ANALYTICS_KEY);
    expect(before.map((row) => row.ioc)).toEqual(['9.9.9.9', IP]);

    behaviour.abuse = ok('abuse', 'malicious', { abuseipdb: { ok: true, score: 95 } });
    expect(await retry('abuse')).toMatchObject({ ok: true, status: 'ok' });

    const after = await history();
    expect(after.map((row) => row.ioc)).toEqual(['9.9.9.9', IP]);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).toMatchObject({ ts: before[1]!.ts, threatLevel: 'malicious' });
    expect(statusOf(after[1]!.presentation, 'abuse')).toBe('ok');
    expect(statusOf(after[1]!.presentation, 'vt')).toBe('ok');
    expect(await stored(ANALYTICS_KEY)).toEqual(statsBefore);

    calls.length = 0;
    const cached = await handleScanInputStreaming(IP, 'content', { skipPersist: true });
    expect(calls.length).toBeGreaterThan(0);
    expect(cached.threatLevel).toBe('malicious');
  });

  it('refreshes the slot of a scan that had failed entirely, without a stale error', async () => {
    for (const plugin of getPlugins()) behaviour[plugin.id] = fail(plugin.id);
    await handleScanInputStreaming(IP, 'popup', { bypassCache: true });
    expect((await slot()).payload.ok).toBe(false);
    behaviour.vt = ok('vt', 'suspicious', { stats: { malicious: 1 } });
    await retry('vt');
    const row = await slot();
    expect(row.refreshed).toBe(true);
    expect(row.payload).toMatchObject({ ok: true, threatLevel: 'suspicious' });
    expect(row.payload.errorKey).toBeUndefined();
    expect(row.payload.presentation.errorKey).toBeUndefined();
  });

  it('a failed retry leaves every stored copy untouched', async () => {
    behaviour.abuse = ok('abuse', 'malicious');
    await handleScanInputStreaming(IP, 'popup', { bypassCache: true });
    const before = [await history(), await slot()];
    behaviour.abuse = fail('abuse');
    expect(await retry('abuse')).toMatchObject({ ok: false, errorKey: 'errorPeerTimeout' });
    expect([await history(), await slot()]).toEqual(before);
  });

  it('does not recreate a history row the user has cleared', async () => {
    await handleScanInputStreaming(IP, 'popup', { bypassCache: true });
    await storageSet({ [RECENT_HISTORY_KEY]: [] });
    await retry('abuse');
    expect(await history()).toEqual([]);
  });

  it('VT reanalysis asks only VirusTotal and keeps the other verdicts in history', async () => {
    behaviour.abuse = ok('abuse', 'malicious');
    behaviour.vt = ok('vt', 'clean', { stats: { malicious: 0, harmless: 9 } });
    await handleScanInputStreaming(IP, 'popup', { bypassCache: true });
    calls.length = 0;
    behaviour.vt = ok('vt', 'suspicious', { stats: { malicious: 2, harmless: 7 } });
    const res = await handlers.get('VT_REANALYZE')!({ iocKind: 'ip', ioc: IP, waitForCompletion: true });
    expect(res).toMatchObject({ ok: true, scan: { ok: true, threatLevel: 'suspicious' } });
    expect(calls.map((call) => call.id)).toEqual(['vt']);
    const [row] = await history();
    expect(row).toMatchObject({ threatLevel: 'malicious', stats: { malicious: 2 } });
    expect(statusOf(row!.presentation, 'abuse')).toBe('ok');
  });

  it.each([
    ['abuse', PEER_LOOKUP_TIMEOUT_MS],
    ['vt', VT_PEER_LOOKUP_TIMEOUT_MS],
  ])('a hanging %s lookup ends with errorPeerTimeout at its own budget', async (id, budget) => {
    vi.useFakeTimers();
    try {
      behaviour[id] = () => new Promise(() => {});
      let settled = false;
      const pending = retry(id).finally(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(budget - 1_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await pending).toMatchObject({ ok: false, errorKey: 'errorPeerTimeout' });
    } finally {
      vi.useRealTimers();
    }
  });
});
