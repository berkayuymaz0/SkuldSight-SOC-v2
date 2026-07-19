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

import { runPeerLookups } from './fan-out';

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
