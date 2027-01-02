// Peer fan-out birim testleri — faz, disabled damga, reject izolasyonu.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IntegrationPlugin } from '@/services/integrations/types';
import {
  registerPlugin,
  resetPluginRegistryForTests,
} from '@/services/integrations/registry';
import { peerData } from '@/core/integrations';

const storageGet = vi.fn();

vi.mock('@/services/storage', () => ({
  storageGet: (...args: unknown[]) => storageGet(...args),
}));

vi.mock('./presets-runtime', () => ({
  loadScanPresetProfile: vi.fn(async () => 'quick'),
}));

import { applyRateLimitConfig, getRateLimitConfig, resetRateLimiterForTests } from '@/services/rate-limiter/registry';
import { runPeerLookups, runPeerLookupsStreaming, runPluginLookup } from './fan-out';

function makePlugin(
  partial: Pick<IntegrationPlugin, 'id' | 'capabilities'> & {
    lookup?: IntegrationPlugin['lookup'];
  },
): IntegrationPlugin {
  return {
    id: partial.id,
    displayNameKey: `test.${partial.id}`,
    origins: [],
    capabilities: partial.capabilities,
    lookup:
      partial.lookup ??
      (async () => ({
        integrationId: partial.id,
        status: 'ok' as const,
        data: peerData({ ok: true }, { threatLevel: 'clean' }),
      })),
  };
}

describe('runPeerLookups', () => {
  beforeEach(() => {
    resetPluginRegistryForTests();
    storageGet.mockResolvedValue({
      integrationEnabled: { syncPeer: true, asyncPeer: true, disabledPeer: false },
    });
  });

  afterEach(() => {
    resetPluginRegistryForTests();
    vi.clearAllMocks();
  });

  it('phase=sync skips async peers and stamps disabled', async () => {
    registerPlugin(
      makePlugin({
        id: 'syncPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'asyncPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'async',
        },
        lookup: async () => {
          throw new Error('async should not run in sync phase');
        },
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'disabledPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup: async () => {
          throw new Error('disabled should not run');
        },
      }),
    );

    const result = await runPeerLookups(
      { kind: 'domain', value: 'example.com' },
      {
        phase: 'sync',
        skipExtras: true,
        enabledMap: { syncPeer: true, asyncPeer: true, disabledPeer: false },
      },
    );

    expect(result.byIntegration.syncPeer?.status).toBe('ok');
    expect(result.byIntegration.asyncPeer).toBeUndefined();
    expect(result.byIntegration.disabledPeer?.status).toBe('disabled');
  });

  it('isolates peer reject unless aborted', async () => {
    registerPlugin(
      makePlugin({
        id: 'okPeer',
        capabilities: {
          iocKinds: ['ip'],
          requiresApiKey: false,
          timing: 'sync',
        },
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'boomPeer',
        capabilities: {
          iocKinds: ['ip'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup: async () => {
          throw new Error('boom');
        },
      }),
    );

    const result = await runPeerLookups(
      { kind: 'ip', value: '1.2.3.4' },
      {
        phase: 'sync',
        skipExtras: true,
        enabledMap: { okPeer: true, boomPeer: true },
      },
    );

    expect(result.byIntegration.okPeer?.status).toBe('ok');
    expect(result.byIntegration.boomPeer?.status).toBe('error');
    expect(result.byIntegration.boomPeer?.error).toContain('boom');
    expect(result.ok).toBe(true);
  });

  it('rethrows when signal is aborted after peer reject', async () => {
    const controller = new AbortController();
    registerPlugin(
      makePlugin({
        id: 'abortPeer',
        capabilities: {
          iocKinds: ['ip'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup: async () => {
          controller.abort();
          throw new Error('aborted mid-flight');
        },
      }),
    );
    await expect(
      runPeerLookups(
        { kind: 'ip', value: '1.2.3.4' },
        {
          phase: 'sync',
          skipExtras: true,
          signal: controller.signal,
          enabledMap: { abortPeer: true },
        },
      ),
    ).rejects.toThrow();
  });
});

describe('runPeerLookupsStreaming', () => {
  it('isolates a synchronous plugin throw and still completes healthy peers', async () => {
    const capabilities = { iocKinds: ['domain' as const], requiresApiKey: false, timing: 'sync' as const };
    registerPlugin(makePlugin({ id: 'healthy', capabilities }));
    registerPlugin(makePlugin({ id: 'broken', capabilities, lookup: () => { throw new Error('sync failure'); } }));
    const result = await runPeerLookupsStreaming({ kind: 'domain', value: 'example.com' }, { skipExtras: true });
    expect(result.ok).toBe(true);
    expect(result.byIntegration.healthy?.status).toBe('ok');
    expect(result.byIntegration.broken).toMatchObject({ status: 'error', error: 'sync failure' });
  });

  it('aborts without waiting for an uncooperative provider timeout', async () => {
    const controller = new AbortController();
    let markStarted!: () => void;
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    registerPlugin(makePlugin({
      id: 'hung', capabilities: { iocKinds: ['domain'], requiresApiKey: false, timing: 'sync' },
      lookup: () => { markStarted(); return new Promise(() => {}); },
    }));
    const run = runPeerLookupsStreaming({ kind: 'domain', value: 'example.com' }, { skipExtras: true, signal: controller.signal });
    const assertion = expect(run).rejects.toMatchObject({ name: 'AbortError' });
    await started;
    controller.abort();
    await assertion;
  });

  beforeEach(() => {
    resetPluginRegistryForTests();
    storageGet.mockResolvedValue({
      integrationEnabled: { fastPeer: true, slowPeer: true, disabledPeer: false },
    });
  });

  afterEach(() => {
    resetPluginRegistryForTests();
    vi.clearAllMocks();
  });

  it('calls onPeerComplete in completion order with shrinking pendingIds', async () => {
    const order: string[] = [];
    registerPlugin(
      makePlugin({
        id: 'fastPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup: async () => {
          await new Promise((r) => setTimeout(r, 5));
          return {
            integrationId: 'fastPeer',
            status: 'ok' as const,
            data: peerData({ ok: true }, { threatLevel: 'clean' }),
          };
        },
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'slowPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'async',
        },
        lookup: async () => {
          await new Promise((r) => setTimeout(r, 30));
          return {
            integrationId: 'slowPeer',
            status: 'ok' as const,
            data: peerData({ ok: true }, { threatLevel: 'suspicious' }),
          };
        },
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'disabledPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup: async () => {
          throw new Error('disabled should not run');
        },
      }),
    );

    const progress: Array<{ id: string; pending: string[] }> = [];
    const result = await runPeerLookupsStreaming(
      { kind: 'domain', value: 'example.com' },
      {
        skipExtras: true,
        enabledMap: { fastPeer: true, slowPeer: true, disabledPeer: false },
      },
      ({ completedId, pendingIds, accumulated }) => {
        if (!completedId) {
          // Initial pending snapshot
          expect(pendingIds.length).toBeGreaterThan(0);
          return;
        }
        order.push(completedId);
        progress.push({ id: completedId, pending: [...pendingIds] });
        expect(accumulated.byIntegration[completedId]?.status).toBe('ok');
      },
    );

    expect(order[0]).toBe('fastPeer');
    expect(order[1]).toBe('slowPeer');
    expect(progress[0]?.pending).toEqual(['slowPeer']);
    expect(progress[1]?.pending).toEqual([]);
    expect(result.byIntegration.fastPeer?.status).toBe('ok');
    expect(result.byIntegration.slowPeer?.status).toBe('ok');
    expect(result.byIntegration.disabledPeer?.status).toBe('disabled');
  });

  it('runs sync and async peers together (phase=all)', async () => {
    registerPlugin(
      makePlugin({
        id: 'syncPeer',
        capabilities: {
          iocKinds: ['ip'],
          requiresApiKey: false,
          timing: 'sync',
        },
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'asyncPeer',
        capabilities: {
          iocKinds: ['ip'],
          requiresApiKey: false,
          timing: 'async',
        },
      }),
    );

    const completed: string[] = [];
    await runPeerLookupsStreaming(
      { kind: 'ip', value: '1.2.3.4' },
      { skipExtras: true, enabledMap: { syncPeer: true, asyncPeer: true } },
      ({ completedId }) => {
        if (!completedId) {
          return;
        }
        completed.push(completedId);
      },
    );

    expect(completed.sort()).toEqual(['asyncPeer', 'syncPeer']);
  });

  it('keeps onPeerComplete ordered when a callback is slow', async () => {
    const order: string[] = [];
    let releaseNotify!: () => void;
    const notifyGate = new Promise<void>((r) => {
      releaseNotify = r;
    });

    registerPlugin(
      makePlugin({
        id: 'fastPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup: async () => ({
          integrationId: 'fastPeer',
          status: 'ok' as const,
          data: peerData({ ok: true }, { threatLevel: 'clean' }),
        }),
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'slowPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'async',
        },
        lookup: async () => {
          await new Promise((r) => setTimeout(r, 15));
          return {
            integrationId: 'slowPeer',
            status: 'ok' as const,
            data: peerData({ ok: true }, { threatLevel: 'suspicious' }),
          };
        },
      }),
    );

    const done = runPeerLookupsStreaming(
      { kind: 'domain', value: 'example.com' },
      { skipExtras: true, enabledMap: { fastPeer: true, slowPeer: true } },
      async ({ completedId }) => {
        if (!completedId) {
          return;
        }
        order.push(`start:${completedId}`);
        if (completedId === 'fastPeer') {
          await notifyGate;
        }
        order.push(`end:${completedId}`);
      },
    );

    await new Promise((r) => setTimeout(r, 40));
    // notifyChain stays ordered: slow notify must not start while fast is held
    expect(order).toEqual(['start:fastPeer']);
    releaseNotify();
    const result = await done;
    expect(order).toEqual([
      'start:fastPeer',
      'end:fastPeer',
      'start:slowPeer',
      'end:slowPeer',
    ]);
    expect(result.byIntegration.fastPeer?.status).toBe('ok');
    expect(result.byIntegration.slowPeer?.status).toBe('ok');
  });

  it('isolates onPeerComplete reject so other progress still completes', async () => {
    registerPlugin(
      makePlugin({
        id: 'boomPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup: async () => ({
          integrationId: 'boomPeer',
          status: 'ok' as const,
          data: peerData({ ok: true }, { threatLevel: 'clean' }),
        }),
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'okPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'async',
        },
        lookup: async () => {
          await new Promise((r) => setTimeout(r, 10));
          return {
            integrationId: 'okPeer',
            status: 'ok' as const,
            data: peerData({ ok: true }, { threatLevel: 'clean' }),
          };
        },
      }),
    );

    const ids: string[] = [];
    const result = await runPeerLookupsStreaming(
      { kind: 'domain', value: 'example.com' },
      { skipExtras: true, enabledMap: { boomPeer: true, okPeer: true } },
      ({ completedId }) => {
        if (!completedId) {
          return;
        }
        ids.push(completedId);
        if (completedId === 'boomPeer') {
          throw new Error('notify boom');
        }
      },
    );
    expect(ids).toContain('boomPeer');
    expect(ids).toContain('okPeer');
    expect(result.byIntegration.boomPeer?.status).toBe('ok');
    expect(result.byIntegration.okPeer?.status).toBe('ok');
  });

  it('times out a hanging peer without aborting sibling completion', async () => {
    vi.useFakeTimers();
    try {
      registerPlugin(
        makePlugin({
          id: 'hangPeer',
          capabilities: {
            iocKinds: ['domain'],
            requiresApiKey: false,
            timing: 'sync',
          },
          lookup: async (ctx) => {
            await new Promise<void>((_resolve, reject) => {
              const onAbort = () => {
                reject(ctx.signal?.reason ?? new Error('aborted'));
              };
              if (ctx.signal?.aborted) {
                onAbort();
                return;
              }
              ctx.signal?.addEventListener('abort', onAbort, { once: true });
            });
            return {
              integrationId: 'hangPeer',
              status: 'ok' as const,
              data: peerData({ ok: true }, { threatLevel: 'clean' }),
            };
          },
        }),
      );
      registerPlugin(
        makePlugin({
          id: 'okPeer',
          capabilities: {
            iocKinds: ['domain'],
            requiresApiKey: false,
            timing: 'sync',
          },
          lookup: async () => ({
            integrationId: 'okPeer',
            status: 'ok' as const,
            data: peerData({ ok: true }, { threatLevel: 'clean' }),
          }),
        }),
      );

      const pending = runPeerLookups(
        { kind: 'domain', value: 'example.com' },
        {
          skipExtras: true,
          phase: 'all',
          enabledMap: { hangPeer: true, okPeer: true },
        },
      );
      await vi.advanceTimersByTimeAsync(45_000);
      const result = await pending;
      expect(result.byIntegration.hangPeer?.status).toBe('error');
      expect(result.byIntegration.hangPeer?.errorKey).toBe('errorPeerTimeout');
      expect(result.byIntegration.okPeer?.status).toBe('ok');
      // The bulkhead also covers local queueing/back-off — not an outage signal.
      const { isProviderDegraded } = await import('@/services/integrations/provider-health');
      expect(isProviderDegraded('hangPeer')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses VT 180s hang budget when skipPolling is unset', async () => {
    vi.useFakeTimers();
    try {
      registerPlugin(
        makePlugin({
          id: 'vt',
          capabilities: {
            iocKinds: ['url'],
            requiresApiKey: false,
            timing: 'sync',
          },
          lookup: async (ctx) => {
            await new Promise<void>((_resolve, reject) => {
              const onAbort = () => {
                reject(ctx.signal?.reason ?? new Error('aborted'));
              };
              if (ctx.signal?.aborted) {
                onAbort();
                return;
              }
              ctx.signal?.addEventListener('abort', onAbort, { once: true });
            });
            return { integrationId: 'vt', status: 'ok' as const };
          },
        }),
      );

      const pending = runPeerLookups(
        { kind: 'url', value: 'https://evil.com/x' },
        {
          skipExtras: true,
          phase: 'all',
          enabledMap: { vt: true },
        },
      );
      await vi.advanceTimersByTimeAsync(45_000);
      // Still hanging under VT budget
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(135_000);
      const result = await pending;
      expect(result.byIntegration.vt?.status).toBe('error');
      expect(result.byIntegration.vt?.errorKey).toBe('errorPeerTimeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives a batch line its whole VirusTotal interval on top of the hang budget', async () => {
    applyRateLimitConfig({ vt: { enabled: true, intervalMs: 60_000, intervalCap: 1 } });
    vi.useFakeTimers();
    try {
      const pending = runPluginLookup(
        { id: 'vt', lookup: () => new Promise((resolve) => setTimeout(() => resolve({ integrationId: 'vt', status: 'ok' }), 70_000)) },
        { detected: { kind: 'ip', value: '1.1.1.1' }, vt: { skipExtras: true, skipPolling: true }, settings: {} },
      );
      await vi.advanceTimersByTimeAsync(71_000);
      expect((await pending).status).toBe('ok');
    } finally {
      vi.useRealTimers();
      resetRateLimiterForTests();
    }
  });

  it('still ends a batch line that hangs beyond the budget and its interval', async () => {
    vi.useFakeTimers();
    try {
      registerPlugin(
        makePlugin({
          id: 'vt',
          capabilities: {
            iocKinds: ['url'],
            requiresApiKey: false,
            timing: 'sync',
          },
          lookup: async (ctx) => {
            await new Promise<void>((_resolve, reject) => {
              const onAbort = () => {
                reject(ctx.signal?.reason ?? new Error('aborted'));
              };
              if (ctx.signal?.aborted) {
                onAbort();
                return;
              }
              ctx.signal?.addEventListener('abort', onAbort, { once: true });
            });
            return { integrationId: 'vt', status: 'ok' as const };
          },
        }),
      );

      const pending = runPeerLookups(
        { kind: 'url', value: 'https://evil.com/x' },
        {
          skipExtras: true,
          skipPolling: true,
          phase: 'all',
          enabledMap: { vt: true },
        },
      );
      await vi.advanceTimersByTimeAsync(45_000 + getRateLimitConfig().vt!.intervalMs);
      const result = await pending;
      expect(result.byIntegration.vt?.status).toBe('error');
      expect(result.byIntegration.vt?.errorKey).toBe('errorPeerTimeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips degraded providers on the next scan within TTL', async () => {
    const {
      clearProviderHealthForTests,
      markProviderDegraded,
    } = await import('@/services/integrations/provider-health');
    clearProviderHealthForTests();
    markProviderDegraded('degradedPeer', 'timeout');

    const lookup = vi.fn(async () => ({
      integrationId: 'degradedPeer',
      status: 'ok' as const,
      data: peerData({ ok: true }, { threatLevel: 'clean' }),
    }));
    const healthyLookup = vi.fn(async () => ({
      integrationId: 'healthyPeer',
      status: 'ok' as const,
      data: peerData({ ok: true }, { threatLevel: 'clean' }),
    }));

    registerPlugin(
      makePlugin({
        id: 'degradedPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup,
      }),
    );
    registerPlugin(
      makePlugin({
        id: 'healthyPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup: healthyLookup,
      }),
    );

    const result = await runPeerLookups(
      { kind: 'domain', value: 'example.com' },
      {
        phase: 'sync',
        enabledMap: { degradedPeer: true, healthyPeer: true },
      },
    );

    expect(lookup).not.toHaveBeenCalled();
    expect(healthyLookup).toHaveBeenCalledTimes(1);
    expect(result.byIntegration.degradedPeer?.status).toBe('error');
    expect(result.byIntegration.degradedPeer?.errorKey).toBe('errorProviderDegraded');
    expect(result.byIntegration.healthyPeer?.status).toBe('ok');

    clearProviderHealthForTests();
  });

  it('runs degraded peers when ignoreProviderHealth is set', async () => {
    const {
      clearProviderHealthForTests,
      markProviderDegraded,
    } = await import('@/services/integrations/provider-health');
    clearProviderHealthForTests();
    markProviderDegraded('degradedPeer', 'timeout');

    const lookup = vi.fn(async () => ({
      integrationId: 'degradedPeer',
      status: 'ok' as const,
      data: peerData({ ok: true }, { threatLevel: 'clean' }),
    }));
    registerPlugin(
      makePlugin({
        id: 'degradedPeer',
        capabilities: {
          iocKinds: ['domain'],
          requiresApiKey: false,
          timing: 'sync',
        },
        lookup,
      }),
    );

    const result = await runPeerLookups(
      { kind: 'domain', value: 'example.com' },
      {
        phase: 'sync',
        enabledMap: { degradedPeer: true },
        ignoreProviderHealth: true,
      },
    );

    expect(lookup).toHaveBeenCalledTimes(1);
    expect(result.byIntegration.degradedPeer?.status).toBe('ok');
    clearProviderHealthForTests();
  });
});
