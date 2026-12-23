// Scan orchestrator birim testleri — fan-out mock ile pipeline doğrulaması.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DetectedIoc } from '@/core/ioc/detect';
import { resetPluginRegistryForTests } from '@/services/integrations/registry';

const detectIoc = vi.fn<(raw: string) => DetectedIoc>();
const storageGet = vi.fn();
const enqueueScan = vi.fn(async <T>(fn: () => Promise<T>, _opts?: unknown) => fn());
const queueDepth = vi.fn((_lane?: string) => 0);
const loadScanPresetProfile = vi.fn();
const runPeerLookups = vi.fn();
const runPeerLookupsStreaming = vi.fn();
const readEnabledMap = vi.fn(async () => ({ vt: true, abuse: true, usom: true }));

vi.mock('@/core/ioc/detect', () => ({
  detectIoc: (raw: string) => detectIoc(raw),
}));

vi.mock('@/services/integrations/register-all', () => ({
  ensurePluginsRegistered: () => undefined,
  resetPluginRegistrationFlagForTests: () => undefined,
}));

vi.mock('@/services/storage', () => ({
  storageGet: (...args: unknown[]) => storageGet(...args),
}));

vi.mock('@/services/rate-limiter/scan-queue', () => ({
  enqueueScan: (fn: () => Promise<unknown>, opts?: { lane?: string }) => enqueueScan(fn, opts),
  enqueueBatchScan: (fn: () => Promise<unknown>) => enqueueScan(fn),
  queueDepth: (lane?: string) => queueDepth(lane),
}));

vi.mock('./presets-runtime', () => ({
  loadScanPresetProfile: (...args: unknown[]) => loadScanPresetProfile(...args),
  wireCustomVerdict: vi.fn(),
}));

vi.mock('./fan-out', () => ({
  runPeerLookups: (...args: unknown[]) => runPeerLookups(...args),
  runPeerLookupsStreaming: (...args: unknown[]) => runPeerLookupsStreaming(...args),
  readEnabledMap: () => readEnabledMap(),
}));

vi.mock('@/services/integrations/vt', () => ({
  extractStats: () => ({
    malicious: 0,
    suspicious: 0,
    undetected: 0,
    harmless: 0,
    timeout: 0,
    failure: 0,
    confirmedTimeout: 0,
    typeUnsupported: 0,
  }),
}));

import {
  resetInflightScansForTests,
  runScanPreparedStreaming,
  scanIoc,
  scanIocStreaming,
  toWireScanPayload,
} from './orchestrator';
import { clearScanCache } from './scan-cache';
import { peerData } from '@/core/integrations';
import type { ScanResult } from './result';
import type { PeerStreamProgress } from './fan-out';
describe('scan orchestrator', () => {
  it('toWireScanPayload strips SW-internal scanResult and keeps meta', () => {
    const wire = toWireScanPayload({
      ok: true,
      ioc: '1.1.1.1',
      iocKind: 'ip',
      pendingPeers: [],
      asyncPeersPending: false,
      asyncPeersFailed: true,
      scanResult: {
        ok: true,
        ioc: '1.1.1.1',
        iocKind: 'ip',
        byIntegration: { vt: { integrationId: 'vt', status: 'ok' } },
      },
      presentation: { ioc: '1.1.1.1', iocKind: 'ip', ok: true, cards: [] },
    });
    expect(wire).not.toHaveProperty('scanResult');
    expect(wire.ok).toBe(true);
    expect(wire.asyncPeersFailed).toBe(true);
    expect(wire.presentation?.ioc).toBe('1.1.1.1');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    clearScanCache();
    resetPluginRegistryForTests();
    storageGet.mockResolvedValue({});
    loadScanPresetProfile.mockResolvedValue('quick');
    runPeerLookups.mockResolvedValue({
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      byIntegration: {
        vt: {
          integrationId: 'vt',
          status: 'ok',
          data: peerData({
            ok: true,
            ioc: 'example.com',
            iocKind: 'domain',
            stats: {
              malicious: 1,
              suspicious: 0,
              undetected: 70,
              harmless: 0,
              timeout: 0,
              failure: 0,
              confirmedTimeout: 0,
              typeUnsupported: 0,
            },
            threatLevel: 'malicious',
          }),
        },
      },
    });
  });

  afterEach(() => {
    resetPluginRegistryForTests();
  });

  it('returns classification error for unknown IoC input', async () => {
    detectIoc.mockReturnValue({ kind: 'unknown', value: 'not-an-ioc' });

    const result = await runScanPreparedStreaming('not-an-ioc');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('Could not classify IoC');
    expect(enqueueScan).not.toHaveBeenCalled();
  });

  it('runs domain scan with skipExtras and skips preset loading', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });

    const result = await scanIoc({ kind: 'domain', value: 'example.com' }, { skipExtras: true });

    expect(result.ok).toBe(true);
    expect(result.scanResult).toBeTruthy();
    expect(result.presentation).toBeTruthy();
    expect(loadScanPresetProfile).not.toHaveBeenCalled();
    expect(runPeerLookups).toHaveBeenCalledWith(
      { kind: 'domain', value: 'example.com' },
      expect.objectContaining({ skipExtras: true, phase: 'sync', enabledMap: expect.any(Object) }),
    );
  });

  it('queues prepared scans through enqueueScan', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    queueDepth.mockReturnValue(2);

    runPeerLookupsStreaming.mockResolvedValueOnce({
      ok: true, ioc: 'example.com', iocKind: 'domain', byIntegration: {},
    });

    const result = await runScanPreparedStreaming('example.com', { skipExtras: true });

    expect(enqueueScan).toHaveBeenCalled();
    expect(result.queued).toBe(true);
    expect(result.queueAhead).toBe(2);
  });

  it('returns cached payload when cache hits', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    // Sync-only path writes cache; full Phase A defers write to Phase B / streaming.
    await scanIoc(
      { kind: 'domain', value: 'example.com' },
      { skipExtras: true, skipAsyncPeers: true },
    );
    runPeerLookups.mockClear();

    const cached = await scanIoc(
      { kind: 'domain', value: 'example.com' },
      { skipExtras: true, skipAsyncPeers: true },
    );

    expect(cached.ok).toBe(true);
    expect(runPeerLookups).not.toHaveBeenCalled();
  });

  it('does not cache Phase A under full key when Phase B may follow', async () => {
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    await scanIoc({ kind: 'domain', value: 'example.com' }, { skipExtras: true });
    runPeerLookups.mockClear();

    await scanIoc({ kind: 'domain', value: 'example.com' }, { skipExtras: true });

    expect(runPeerLookups).toHaveBeenCalled();
  });

  it('uses the same URL privacy snapshot for cache identity and provider settings', async () => {
    const detected = { kind: 'url' as const, value: 'https://example.com/a?secret=1' };
    let fullUrls = false;
    storageGet.mockImplementation(async () => ({ vtScanFullUrls: fullUrls }));
    runPeerLookups.mockResolvedValue({ ok: true, ioc: detected.value, iocKind: 'url', byIntegration: {} });
    const opts = { skipExtras: true, skipAsyncPeers: true };
    await scanIoc(detected, opts);
    expect(runPeerLookups).toHaveBeenLastCalledWith(detected, expect.objectContaining({
      settings: expect.objectContaining({ scanFullUrls: false }),
    }));
    fullUrls = true;
    await scanIoc(detected, opts);
    expect(runPeerLookups).toHaveBeenCalledTimes(2);
    expect(runPeerLookups).toHaveBeenLastCalledWith(detected, expect.objectContaining({
      settings: expect.objectContaining({ scanFullUrls: true }),
    }));
    await scanIoc(detected, opts);
    expect(runPeerLookups).toHaveBeenCalledTimes(2);
  });

  it('does not cache a streaming result completed after cache invalidation', async () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const result = { ok: true, ioc: detected.value, iocKind: detected.kind, byIntegration: {} };
    runPeerLookupsStreaming.mockImplementationOnce(async () => {
      clearScanCache();
      return result;
    }).mockResolvedValueOnce(result);
    await scanIocStreaming(detected, { skipExtras: true });
    await scanIocStreaming(detected, { skipExtras: true });
    expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(2);
  });

  describe('scanIocStreaming', () => {
    it('emits partial then final for each peer completion', async () => {
      const phases: string[] = [];
      const pendingLens: number[] = [];

      runPeerLookupsStreaming.mockImplementation(
        async (
          _detected: DetectedIoc,
          _opts: unknown,
          onPeerComplete?: (p: PeerStreamProgress) => void | Promise<void>,
        ) => {
          const base: ScanResult = {
            ok: true,
            ioc: 'example.com',
            iocKind: 'domain',
            byIntegration: {},
          };
          const afterVt: ScanResult = {
            ...base,
            byIntegration: {
              vt: {
                integrationId: 'vt',
                status: 'ok',
                data: peerData({ threatLevel: 'clean' }, { threatLevel: 'clean' }),
              },
            },
          };
          if (onPeerComplete) {
            await onPeerComplete({
              accumulated: afterVt,
              completedId: 'vt',
              pendingIds: ['usom'],
            });
          }
          const afterAll: ScanResult = {
            ...afterVt,
            byIntegration: {
              ...afterVt.byIntegration,
              usom: {
                integrationId: 'usom',
                status: 'ok',
                data: peerData({ usom: { listed: false } }, { threatLevel: 'clean' }),
              },
            },
          };
          if (onPeerComplete) {
            await onPeerComplete({
              accumulated: afterAll,
              completedId: 'usom',
              pendingIds: [],
            });
          }
          return afterAll;
        },
      );

      const final = await scanIocStreaming(
        { kind: 'domain', value: 'example.com' },
        { skipExtras: true, bypassCache: true },
        (progress) => {
          phases.push(progress.phase);
          pendingLens.push(progress.pendingPeers.length);
        },
      );

      expect(phases).toEqual(['partial', 'final']);
      expect(pendingLens).toEqual([1, 0]);
      expect(final.scanResult?.byIntegration.vt?.status).toBe('ok');
      expect(final.scanResult?.byIntegration.usom?.status).toBe('ok');
      expect(final.pendingPeers).toEqual([]);
    });

    it('emits a single phase=final when the only peer is skipped', async () => {
      const phases: string[] = [];
      runPeerLookupsStreaming.mockImplementation(
        async (
          _detected: DetectedIoc,
          _opts: unknown,
          onPeerComplete?: (p: PeerStreamProgress) => void | Promise<void>,
        ) => {
          const after: ScanResult = {
            ok: true,
            ioc: 'example.com',
            iocKind: 'domain',
            byIntegration: {
              vt: { integrationId: 'vt', status: 'skipped' },
            },
          };
          if (onPeerComplete) {
            await onPeerComplete({
              accumulated: after,
              completedId: 'vt',
              pendingIds: [],
            });
          }
          return after;
        },
      );

      await scanIocStreaming(
        { kind: 'domain', value: 'example.com' },
        { skipExtras: true, bypassCache: true },
        (progress) => {
          phases.push(progress.phase);
        },
      );

      expect(phases).toEqual(['final']);
    });
  });

  describe('lane queue bypass and in-flight joining', () => {
    const domainResult: ScanResult = {
      ok: true, ioc: 'example.com', iocKind: 'domain', byIntegration: {},
    };

    beforeEach(() => {
      detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    });

    afterEach(() => {
      resetInflightScansForTests();
    });

    it('serves a cache hit without entering the lane queue', async () => {
      runPeerLookupsStreaming.mockResolvedValue(domainResult);
      await runScanPreparedStreaming('example.com', { skipExtras: true, scanQueueLane: 'content' });
      enqueueScan.mockClear();

      const phases: string[] = [];
      const hit = await runScanPreparedStreaming(
        'example.com',
        { skipExtras: true, scanQueueLane: 'content' },
        (progress) => { phases.push(progress.phase); },
      );

      expect(enqueueScan).not.toHaveBeenCalled();
      expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(1);
      expect(hit).toMatchObject({ ok: true, queued: false, queueAhead: 0 });
      expect(phases).toEqual(['final']);
    });

    it('runs concurrent identical scans once and gives both callers the result', async () => {
      let release!: (value: ScanResult) => void;
      runPeerLookupsStreaming.mockReturnValueOnce(new Promise<ScanResult>((resolve) => { release = resolve; }));

      const owner = runScanPreparedStreaming('example.com', { skipExtras: true, scanQueueLane: 'ui' });
      const joinerPhases: string[] = [];
      const joiner = runScanPreparedStreaming(
        'example.com',
        { skipExtras: true, scanQueueLane: 'content' },
        (progress) => { joinerPhases.push(progress.phase); },
      );
      await vi.waitFor(() => expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(1));
      release(domainResult);

      await expect(owner).resolves.toMatchObject({ ok: true });
      await expect(joiner).resolves.toMatchObject({ ok: true, queued: false });
      expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(1);
      expect(enqueueScan).toHaveBeenCalledTimes(1);
      expect(joinerPhases).toEqual(['final']);
    });

    it('does not join when the caller forces a rescan', async () => {
      let release!: (value: ScanResult) => void;
      runPeerLookupsStreaming
        .mockReturnValueOnce(new Promise<ScanResult>((resolve) => { release = resolve; }))
        .mockResolvedValueOnce(domainResult);

      const first = runScanPreparedStreaming('example.com', { skipExtras: true });
      await vi.waitFor(() => expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(1));
      const forced = runScanPreparedStreaming('example.com', { skipExtras: true, bypassCache: true });
      await expect(forced).resolves.toMatchObject({ ok: true });
      release(domainResult);
      await first;

      expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(2);
    });

    it('runs its own scan when the joined scan is cancelled by its owner', async () => {
      const ownerAbort = new AbortController();
      runPeerLookupsStreaming
        .mockImplementationOnce((_d: DetectedIoc, opts: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            opts.signal?.addEventListener('abort', () => {
              reject(Object.assign(new Error('Scan aborted'), { name: 'AbortError' }));
            });
          }))
        .mockResolvedValueOnce(domainResult);

      const owner = runScanPreparedStreaming('example.com', { skipExtras: true, signal: ownerAbort.signal });
      await vi.waitFor(() => expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(1));
      const joiner = runScanPreparedStreaming('example.com', { skipExtras: true });
      ownerAbort.abort();

      await expect(owner).rejects.toMatchObject({ name: 'AbortError' });
      await expect(joiner).resolves.toMatchObject({ ok: true });
      expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(2);
    });

    it('lets a joiner cancel its own wait without cancelling the owner', async () => {
      let release!: (value: ScanResult) => void;
      runPeerLookupsStreaming.mockReturnValueOnce(new Promise<ScanResult>((resolve) => { release = resolve; }));

      const owner = runScanPreparedStreaming('example.com', { skipExtras: true });
      await vi.waitFor(() => expect(runPeerLookupsStreaming).toHaveBeenCalledTimes(1));
      const joinerAbort = new AbortController();
      const joiner = runScanPreparedStreaming('example.com', { skipExtras: true, signal: joinerAbort.signal });
      await Promise.resolve();
      joinerAbort.abort();

      await expect(joiner).rejects.toMatchObject({ name: 'AbortError' });
      release(domainResult);
      await expect(owner).resolves.toMatchObject({ ok: true });
    });
  });
});
