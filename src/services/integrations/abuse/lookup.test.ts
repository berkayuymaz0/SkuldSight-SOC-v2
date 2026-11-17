// Abuse peer lookup — kind/key guard birim testleri.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LookupContext } from '@/services/integrations/types';

const getStoredApiKeyState = vi.fn();
const enrichAbuseForIp = vi.fn();

vi.mock('@/services/integrations/abuse', () => ({
  enrichAbuseForIp: (...args: unknown[]) => enrichAbuseForIp(...args),
}));
vi.mock('@/services/storage', () => ({
  getStoredApiKeyState: (...args: unknown[]) => getStoredApiKeyState(...args),
  storageGet: vi.fn(async () => ({})),
}));

import { lookupAbuse } from './lookup';

describe('lookupAbuse', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips non-ip IoCs', async () => {
    const ctx: LookupContext = {
      detected: { kind: 'domain', value: 'example.com' },
    };
    const result = await lookupAbuse(ctx);
    expect(result).toEqual({ integrationId: 'abuse', status: 'skipped' });
    expect(getStoredApiKeyState).not.toHaveBeenCalled();
    expect(enrichAbuseForIp).not.toHaveBeenCalled();
  });

  it('returns disabled without API key', async () => {
    getStoredApiKeyState.mockResolvedValue({ key: '', expired: false });
    const ctx: LookupContext = {
      detected: { kind: 'ip', value: '8.8.8.8' },
    };
    const result = await lookupAbuse(ctx);
    expect(result).toMatchObject({
      integrationId: 'abuse',
      status: 'disabled',
      errorKey: 'errorNoKey',
    });
    expect(enrichAbuseForIp).not.toHaveBeenCalled();
  });

  it('does not label legacy missing scores clean', async () => {
    getStoredApiKeyState.mockResolvedValue({ key: 'mock-key', expired: false });
    enrichAbuseForIp.mockResolvedValue({ ok: true, score: null });
    expect(await lookupAbuse({ detected: { kind: 'ip', value: '8.8.8.8' } })).toMatchObject({
      status: 'ok', data: { signals: { threatLevel: 'unknown' } },
    });
  });
});
