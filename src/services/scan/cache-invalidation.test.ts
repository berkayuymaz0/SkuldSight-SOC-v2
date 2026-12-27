import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { INTEGRATION_ENABLED_KEY } from '@/shared/integrations/catalog';
const { broadcast } = vi.hoisted(() => ({ broadcast: vi.fn() }));
vi.mock('@/messaging/broadcast', () => ({ broadcastScanCacheCleared: broadcast }));
vi.mock('@/services/integrations/registry', () => ({ getPlugins: () => [
  { storage: { apiKey: 'otxApiKey', apiKeySavedAt: 'otxApiKeySavedAt' } },
  { storage: { apiKey: 'abusechApiKey', apiKeySavedAt: 'abusechApiKeySavedAt' } },
] }));
import { registerScanCacheInvalidation } from './cache-invalidation';
import { buildScanCacheKey, getCachedScanResult, setCachedScanResult, clearScanCache } from './scan-cache';

describe('scan cache settings invalidation', () => {
  beforeEach(() => { fakeBrowser.reset(); broadcast.mockClear(); clearScanCache(); });

  it.each([STORAGE_KEYS.scanPreset, STORAGE_KEYS.scanPresets, STORAGE_KEYS.scanFullUrls,
    INTEGRATION_ENABLED_KEY, STORAGE_KEYS.apiKeyTtlDays, 'otxApiKey', 'otxApiKeySavedAt', 'abusechApiKey'])
  ('invalidates SW and content caches when %s changes', async name => {
    registerScanCacheInvalidation();
    const key = buildScanCacheKey({ kind: 'domain', value: 'example.com' }, null, {});
    setCachedScanResult(key, { ok: true, ioc: 'example.com', iocKind: 'domain', byIntegration: {} });
    await fakeBrowser.storage.onChanged.trigger({ [name]: { oldValue: 'previous', newValue: 'next' } }, 'local');
    expect(getCachedScanResult(key)).toBeNull();
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it('keeps the caches when an empty key field is written for the first time', async () => {
    registerScanCacheInvalidation();
    await fakeBrowser.storage.onChanged.trigger({ abusechApiKey: { newValue: '' }, abusechApiKeySavedAt: { newValue: 0 } }, 'local');
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('ignores unrelated UI settings and session writes', async () => {
    registerScanCacheInvalidation();
    await fakeBrowser.storage.onChanged.trigger({ vtPopupTheme: { newValue: 'light' } }, 'local');
    await fakeBrowser.storage.onChanged.trigger({ [STORAGE_KEYS.scanFullUrls]: { newValue: true } }, 'session');
    expect(broadcast).not.toHaveBeenCalled();
  });
});
