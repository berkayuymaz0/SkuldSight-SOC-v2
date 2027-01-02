import { beforeEach, describe, expect, it, vi } from 'vitest';

const storageGet = vi.fn();
const storageSet = vi.fn();
const storageRemove = vi.fn();
const enqueueLocalDataWrite = vi.fn(async (fn: () => Promise<void>) => fn());

vi.mock('@/services/analytics', () => ({
  enqueueLocalDataWrite: (fn: () => Promise<void>) => enqueueLocalDataWrite(fn),
}));
vi.mock('@/services/storage', () => ({
  storageGet: (...args: unknown[]) => storageGet(...args),
  storageSet: (...args: unknown[]) => storageSet(...args),
  storageRemove: (...args: unknown[]) => storageRemove(...args),
}));

import {
  INTEGRATION_SETTINGS_EXTRAS_ALLOWLIST,
  setIntegrationSettings,
} from './integration-settings';
import {
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
} from '@/shared/integrations/catalog';
import { INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import { STORAGE_KEYS } from '@/shared/storage-keys';

describe('setIntegrationSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageGet.mockResolvedValue({});
    storageSet.mockResolvedValue(undefined);
    storageRemove.mockResolvedValue(undefined);
  });

  it('saves a VirusTotal user name or its removal, never a pasted key', async () => {
    for (const vtUsername of ['analyst42', '', 'a'.repeat(64)]) {
      await setIntegrationSettings({ integrationId: 'vt', extras: { vtUsername } });
    }
    expect(storageSet.mock.calls.map(([w]) => w.vtUsername)).toEqual(['analyst42', '', undefined]);
  });

  it('allowlists extras and never lets them override rate/enable maps', async () => {
    storageGet.mockResolvedValue({
      [INTEGRATION_ENABLED_KEY]: { vt: true, abuse: false },
      [INTEGRATION_RATE_LIMITS_KEY]: {
        vt: { enabled: true, intervalMs: 1000, intervalCap: 1 },
      },
    });
    await setIntegrationSettings({
      integrationId: 'vt',
      enabled: true,
      rateLimit: { enabled: true, intervalMs: 2000, intervalCap: 2 },
      extras: {
        [STORAGE_KEYS.scanFullUrls]: true,
        vtApiKey: 'steal-me',
        [INTEGRATION_ENABLED_KEY]: { vt: false },
      },
    });
    expect(INTEGRATION_SETTINGS_EXTRAS_ALLOWLIST).toContain(STORAGE_KEYS.scanFullUrls);
    const write = storageSet.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(write[STORAGE_KEYS.scanFullUrls]).toBe(true);
    expect(write.vtApiKey).toBeUndefined();
    expect(write[INTEGRATION_ENABLED_KEY]).toMatchObject({ vt: true, abuse: false });
    expect(write[INTEGRATION_RATE_LIMITS_KEY]).toMatchObject({
      vt: { intervalMs: 2000, intervalCap: 2 },
    });
  });

  it('merges legacy vtIntegrationEnabled before deleting it', async () => {
    storageGet.mockResolvedValue({
      [INTEGRATION_ENABLED_KEY_LEGACY]: false,
    });
    await setIntegrationSettings({
      integrationId: 'abuse',
      enabled: false,
    });
    const write = storageSet.mock.calls[0]?.[0] as Record<string, unknown>;
    const enabled = write[INTEGRATION_ENABLED_KEY] as Record<string, boolean>;
    expect(enabled.vt).toBe(false);
    expect(enabled.abuse).toBe(false);
    expect(storageRemove).toHaveBeenCalledWith([INTEGRATION_ENABLED_KEY_LEGACY]);
  });
});
