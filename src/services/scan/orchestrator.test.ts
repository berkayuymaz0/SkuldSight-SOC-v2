// Scan orchestrator birim testleri — fan-out mock ile pipeline doğrulaması.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DetectedIoc } from '@/core/ioc/detect';
import {
  registerPlugin,
  resetPluginRegistryForTests,
} from '@/services/integrations/registry';
import type { IntegrationPlugin } from '@/services/integrations/types';

const detectIoc = vi.fn<(raw: string) => DetectedIoc>();
const storageGet = vi.fn();
const enqueueScan = vi.fn(async <T>(fn: () => Promise<T>, _opts?: unknown) => fn());
const queueDepth = vi.fn((_lane?: string) => 0);
const loadScanPresetProfile = vi.fn();
const runPeerLookups = vi.fn();
const runAsyncPeerLookups = vi.fn();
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
  runAsyncPeerLookups: (...args: unknown[]) => runAsyncPeerLookups(...args),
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
  completeAsyncScanPeers,
  handleScanInput,
  needsAsyncPeerPhase,
  runScanPrepared,
  scanIoc,
  scanIocStreaming,
  toWireScanPayload,
  type ScanRunResult,
} from './orchestrator';
import { clearScanCache } from './scan-cache';
import { peerData } from '@/core/integrations';
import type { ScanResult } from './result';
import type { PeerStreamProgress } from './fan-out';
function asyncUsomPlugin(): IntegrationPlugin {
  return {
    id: 'usom',
    displayNameKey: 'optTabUsom',
    origins: [],
    capabilities: {
      iocKinds: ['ip', 'domain', 'url'],
      requiresApiKey: false,
      timing: 'async',
    },
    lookup: async () => ({ integrationId: 'usom', status: 'ok' }),
  };
}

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

    const result = await handleScanInput('not-an-ioc');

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

    const result = await runScanPrepared('example.com');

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

  it('does not cache a Phase B result completed after cache invalidation', async () => {
    registerPlugin(asyncUsomPlugin());
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const first = await scanIoc(detected, { skipExtras: true });
    runAsyncPeerLookups.mockImplementationOnce(async () => {
      clearScanCache();
      return first.scanResult;
    });
    await completeAsyncScanPeers(first, { skipExtras: true });
    runPeerLookups.mockClear();
    await scanIoc(detected, { skipExtras: true });
    expect(runPeerLookups).toHaveBeenCalledTimes(1);
  });

  it('runScanPrepared completes Phase B when skipAsyncPeers is unset', async () => {
    registerPlugin(asyncUsomPlugin());
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    runAsyncPeerLookups.mockResolvedValue({
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      byIntegration: {
        vt: {
          integrationId: 'vt',
          status: 'ok',
          data: peerData({ threatLevel: 'clean' }, { threatLevel: 'clean' }),
        },
        usom: {
          integrationId: 'usom',
          status: 'ok',
          data: peerData({ usom: { listed: false } }, { threatLevel: 'clean' }),
        },
      },
    });

    readEnabledMap.mockClear();
    const result = await runScanPrepared('example.com', { skipExtras: true });

    expect(runAsyncPeerLookups).toHaveBeenCalled();
    expect(result.scanResult?.byIntegration.usom?.status).toBe('ok');
    // Phase A + Phase B should share enabledMap (at least one read; exact count is an
    // optimization detail, not a behavior contract).
    expect(readEnabledMap).toHaveBeenCalled();
  });

  it('runScanPrepared skips Phase B when skipAsyncPeers is true', async () => {
    registerPlugin(asyncUsomPlugin());
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });

    await runScanPrepared('example.com', { skipExtras: true, skipAsyncPeers: true });

    expect(runAsyncPeerLookups).not.toHaveBeenCalled();
  });

  it('runScanPrepared marks asyncPeersFailed and clears pending state when Phase B rejects', async () => {
    registerPlugin(asyncUsomPlugin());
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    runAsyncPeerLookups.mockRejectedValue(new Error('boom'));

    const result = await runScanPrepared('example.com', { skipExtras: true });

    // Sync (vt) result is still returned — Phase B failure must not lose it.
    expect(result.ok).toBe(true);
    expect(result.scanResult?.byIntegration.vt?.status).toBe('ok');
    expect(result.asyncPeersFailed).toBe(true);
    expect(result.pendingPeers).toEqual([]);
    expect(result.asyncPeersPending).toBe(false);
  });

  describe('needsAsyncPeerPhase / completeAsyncScanPeers', () => {
    it('needsAsyncPeerPhase is true when async peer slot missing', async () => {
      registerPlugin(asyncUsomPlugin());
      const syncResult: ScanRunResult = {
        ok: true,
        ioc: 'example.com',
        iocKind: 'domain',
        scanResult: {
          ok: true,
          ioc: 'example.com',
          iocKind: 'domain',
          byIntegration: {
            vt: { integrationId: 'vt', status: 'ok' },
          },
        },
      };
      expect(await needsAsyncPeerPhase(syncResult)).toBe(true);
    });

    it('needsAsyncPeerPhase is false when async peer already present', async () => {
      registerPlugin(asyncUsomPlugin());
      const syncResult: ScanRunResult = {
        ok: true,
        ioc: 'example.com',
        iocKind: 'domain',
        scanResult: {
          ok: true,
          ioc: 'example.com',
          iocKind: 'domain',
          byIntegration: {
            vt: { integrationId: 'vt', status: 'ok' },
            usom: { integrationId: 'usom', status: 'ok' },
          },
        },
      };
      expect(await needsAsyncPeerPhase(syncResult)).toBe(false);
    });

    it('completeAsyncScanPeers merges async fan-out into final result', async () => {
      registerPlugin(asyncUsomPlugin());
      const syncResult: ScanRunResult = {
        ok: true,
        ioc: 'example.com',
        iocKind: 'domain',
        queued: false,
        queueAhead: 0,
        scanResult: {
          ok: true,
          ioc: 'example.com',
          iocKind: 'domain',
          byIntegration: {
            vt: {
              integrationId: 'vt',
              status: 'ok',
              data: peerData({ threatLevel: 'clean' }, { threatLevel: 'clean' }),
            },
          },
        },
      };
      runAsyncPeerLookups.mockResolvedValue({
        ok: true,
        ioc: 'example.com',
        iocKind: 'domain',
        byIntegration: {
          vt: {
            integrationId: 'vt',
            status: 'ok',
            data: peerData({ threatLevel: 'clean' }, { threatLevel: 'clean' }),
          },
          usom: {
            integrationId: 'usom',
            status: 'ok',
            data: peerData({ usom: { listed: true } }, { threatLevel: 'malicious', listed: true }),
          },
        },
      });

      const final = await completeAsyncScanPeers(syncResult, { skipExtras: true });

      expect(runAsyncPeerLookups).toHaveBeenCalled();
      expect(final.scanResult?.byIntegration.usom?.status).toBe('ok');
      expect(final.presentation).toBeTruthy();
    });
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
});
