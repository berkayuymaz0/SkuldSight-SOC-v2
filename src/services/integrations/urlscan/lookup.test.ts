import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LookupContext } from '@/services/integrations/types';

const getStoredApiKeyState = vi.fn();
const storageGet = vi.fn();
const searchUrlscan = vi.fn();

vi.mock('@/services/storage', () => ({
  getStoredApiKeyState: (...args: unknown[]) => getStoredApiKeyState(...args),
  storageGet: (...args: unknown[]) => storageGet(...args),
}));
vi.mock('./urlscan', () => ({
  searchUrlscan: (...args: unknown[]) => searchUrlscan(...args),
}));

import { lookupUrlscan } from './lookup';

function context(kind: 'ip' | 'domain' | 'url' | 'file', value: string): LookupContext {
  return { detected: { kind, value } };
}

describe('lookupUrlscan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getStoredApiKeyState.mockResolvedValue({ key: 'secret', expired: false });
  });

  it('skips unsupported file hashes', async () => {
    await expect(lookupUrlscan(context('file', 'a'.repeat(64)))).resolves.toEqual({
      integrationId: 'urlscan',
      status: 'skipped',
    });
    expect(searchUrlscan).not.toHaveBeenCalled();
  });

  it('returns disabled when the key is missing', async () => {
    getStoredApiKeyState.mockResolvedValue({ key: '', expired: false });
    await expect(lookupUrlscan(context('domain', 'example.com'))).resolves.toMatchObject({
      integrationId: 'urlscan',
      status: 'disabled',
      errorKey: 'errorUrlscanNoKey',
    });
  });

  it('maps malicious, legitimate, and unknown classifications without guessing', async () => {
    for (const [classification, threatLevel] of [
      ['malicious', 'malicious'],
      ['legitimate', 'clean'],
      ['unknown', 'unknown'],
    ] as const) {
      searchUrlscan.mockResolvedValueOnce({
        ok: true,
        found: true,
        total: 1,
        classification,
        searchDateLimitDays: null,
        latest: null,
      });
      const result = await lookupUrlscan(context('domain', 'example.com'));
      expect(result).toMatchObject({
        integrationId: 'urlscan',
        status: 'ok',
        data: { signals: { threatLevel } },
      });
    }
  });

  it('converts provider failures to an isolated peer error', async () => {
    const error = Object.assign(new Error('rate limited'), {
      errorKey: 'errorUrlscanRateLimit',
    });
    searchUrlscan.mockRejectedValue(error);
    await expect(lookupUrlscan(context('url', 'https://example.com'))).resolves.toMatchObject({
      integrationId: 'urlscan',
      status: 'error',
      errorKey: 'errorUrlscanRateLimit',
    });
  });
});
