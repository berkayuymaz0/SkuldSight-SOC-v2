// Abuse peer lookup — kind/key guard birim testleri.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LookupContext } from '@/services/integrations/types';

const hasAbuseApiKey = vi.fn();
const enrichAbuseForIp = vi.fn();

vi.mock('@/services/integrations/abuse', () => ({
  hasAbuseApiKey: (...args: unknown[]) => hasAbuseApiKey(...args),
  enrichAbuseForIp: (...args: unknown[]) => enrichAbuseForIp(...args),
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
    expect(hasAbuseApiKey).not.toHaveBeenCalled();
    expect(enrichAbuseForIp).not.toHaveBeenCalled();
  });

  it('returns disabled without API key', async () => {
    hasAbuseApiKey.mockResolvedValue(false);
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
});
