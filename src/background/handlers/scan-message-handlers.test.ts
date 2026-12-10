// RUN_INTEGRATION_LOOKUP timeout / abort mapping.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const getPlugin = vi.fn();
const readEnabledMap = vi.fn();
const detectIoc = vi.fn();
const clearScanCache = vi.fn();
const submitUrlscanScan = vi.fn();
const getUrlscanScanResult = vi.fn();
const toLookupError = vi.fn((err: unknown) => {
  const e = err as { message?: string; name?: string };
  if (e?.name === 'TimeoutError' || /timed out/i.test(String(e?.message || ''))) {
    return { error: 'Peer lookup timed out', errorKey: 'errorPeerTimeout' };
  }
  return { error: String(e?.message || 'lookup_failed'), errorKey: 'errorUsomGeneric' };
});

vi.mock('@/services/integrations/register-all', () => ({
  ensurePluginsRegistered: () => undefined,
  resetPluginRegistrationFlagForTests: () => undefined,
}));
vi.mock('@/services/integrations/registry', () => ({
  getPlugin: (...args: unknown[]) => getPlugin(...args),
}));
vi.mock('@/services/scan', () => ({
  readEnabledMap: (...args: unknown[]) => readEnabledMap(...args),
  requestVtReanalysis: vi.fn(),
  clearScanCache: (...args: unknown[]) => clearScanCache(...args),
}));
vi.mock('@/core/ioc/detect', () => ({
  detectIoc: (...args: unknown[]) => detectIoc(...args),
}));
vi.mock('@/core/integrations/provider-error', () => ({
  toLookupError: (err: unknown) => toLookupError(err),
}));
vi.mock('@/services/integrations/vt', () => ({
  fetchVtQuotas: vi.fn(),
}));
vi.mock('@/services/integrations/urlscan', () => ({
  fetchUrlscanScreenshot: vi.fn(),
  submitUrlscanScan: (...args: unknown[]) => submitUrlscanScan(...args),
  getUrlscanScanResult: (...args: unknown[]) => getUrlscanScanResult(...args),
}));
vi.mock('@/services/settings/uimode', () => ({
  applyUiMode: vi.fn(),
  openSkuldSightUi: vi.fn(),
}));
vi.mock('@/services/storage', () => ({
  hasStoredApiKey: vi.fn(),
  saveStoredApiKey: vi.fn(),
}));
vi.mock('@/messaging/broadcast', () => ({
  broadcastScanCacheCleared: vi.fn(),
}));
vi.mock('@/shared/log-background-error', () => ({
  logBackgroundError: vi.fn(),
}));
vi.mock('@/services/integrations/provider-health', () => ({
  clearProviderDegraded: vi.fn(),
  markProviderDegraded: vi.fn(),
  isProviderDegraded: vi.fn(() => false),
}));

import { registerScanMessageHandlers } from './scan-message-handlers';
import { INTEGRATION_LOOKUP_TIMEOUT_MS, VT_PEER_LOOKUP_TIMEOUT_MS } from '@/shared/scan/timeouts';

describe('RUN_INTEGRATION_LOOKUP', () => {
  const handlers = new Map<string, (data: unknown) => Promise<unknown>>();

  beforeEach(() => {
    vi.clearAllMocks();
    handlers.clear();
    registerScanMessageHandlers((name, fn) => {
      handlers.set(name, fn as (data: unknown) => Promise<unknown>);
    });
    readEnabledMap.mockResolvedValue({ vt: true, abuse: true });
    detectIoc.mockReturnValue({ kind: 'ip', value: '1.1.1.1' });
  });

  it('maps hanging peer to errorPeerTimeout', async () => {
    vi.useFakeTimers();
    try {
      getPlugin.mockReturnValue({
        id: 'abuse',
        lookup: () => new Promise(() => {}),
      });
      const pending = handlers.get('RUN_INTEGRATION_LOOKUP')!({
        integrationId: 'abuse',
        ioc: '1.1.1.1',
      });
      // Flush dynamic import + setTimeout registration before advancing.
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(INTEGRATION_LOOKUP_TIMEOUT_MS);
      const res = (await pending) as { ok: boolean; errorKey?: string };
      expect(res.ok).toBe(false);
      expect(res.errorKey).toBe('errorPeerTimeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses VT 180s timeout budget', async () => {
    vi.useFakeTimers();
    try {
      getPlugin.mockReturnValue({
        id: 'vt',
        lookup: () => new Promise(() => {}),
      });
      detectIoc.mockReturnValue({ kind: 'url', value: 'https://evil.com' });
      const pending = handlers.get('RUN_INTEGRATION_LOOKUP')!({
        integrationId: 'vt',
        ioc: 'https://evil.com',
      });
      await vi.advanceTimersByTimeAsync(45_000);
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(VT_PEER_LOOKUP_TIMEOUT_MS - 45_000);
      const res = (await pending) as { ok: boolean; errorKey?: string };
      expect(res.ok).toBe(false);
      expect(res.errorKey).toBe('errorPeerTimeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects empty / unknown / disabled IoC', async () => {
    getPlugin.mockReturnValue({ id: 'abuse', lookup: vi.fn() });
    expect(
      await handlers.get('RUN_INTEGRATION_LOOKUP')!({ integrationId: 'abuse', ioc: '' }),
    ).toMatchObject({ ok: false, error: 'missing_ioc' });

    detectIoc.mockReturnValue({ kind: 'unknown', value: 'x' });
    expect(
      await handlers.get('RUN_INTEGRATION_LOOKUP')!({ integrationId: 'abuse', ioc: 'x' }),
    ).toMatchObject({ ok: false, error: 'invalid_ioc' });

    detectIoc.mockReturnValue({ kind: 'ip', value: '1.1.1.1' });
    readEnabledMap.mockResolvedValue({ abuse: false });
    expect(
      await handlers.get('RUN_INTEGRATION_LOOKUP')!({ integrationId: 'abuse', ioc: '1.1.1.1' }),
    ).toMatchObject({ ok: false, status: 'disabled' });
  });

  it('routes URLScan submissions and clears scan cache after completion', async () => {
    submitUrlscanScan.mockResolvedValue({
      ok: true,
      uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
      resultUrl: 'https://urlscan.io/result/0196d976-07f6-7aae-8a57-aa019145f31c/',
      submittedUrl: 'https://example.com/',
      visibility: 'unlisted',
      reused: false,
    });
    getUrlscanScanResult.mockResolvedValue({
      ok: true,
      status: 'complete',
      result: { ok: true, found: true },
    });

    await expect(
      handlers.get('SUBMIT_URLSCAN_SCAN')!({ ioc: 'example.com', iocKind: 'domain' }),
    ).resolves.toMatchObject({ ok: true, visibility: 'unlisted' });
    expect(submitUrlscanScan).toHaveBeenCalledWith('example.com', 'domain');

    await expect(
      handlers.get('GET_URLSCAN_SCAN_RESULT')!({
        uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
      }),
    ).resolves.toMatchObject({ ok: true, status: 'complete' });
    expect(clearScanCache).toHaveBeenCalledTimes(1);
  });

  it('invalidates cached disabled / old-key results when a provider key is saved or cleared', async () => {
    await handlers.get('SAVE_API_KEY')!({ integrationId: 'threatfox', apiKey: 'test-key' });
    expect(clearScanCache).toHaveBeenCalledTimes(1);
    await handlers.get('CLEAR_API_KEY')!({ integrationId: 'threatfox' });
    expect(clearScanCache).toHaveBeenCalledTimes(2);
  });
});
