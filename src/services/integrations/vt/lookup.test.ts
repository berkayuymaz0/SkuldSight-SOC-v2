// VT peer lookup — private IP guard birim testleri.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { lookupVt } from './lookup';
import { hasVtApiKey, vtFetch } from '@/services/integrations/vt';
import type { LookupContext } from '@/services/integrations/types';

vi.mock('@/services/integrations/vt', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/integrations/vt')>();
  return {
    ...actual,
    hasVtApiKey: vi.fn(),
    vtFetch: vi.fn(),
  };
});

vi.mock('./enrich', () => ({
  attachRelationshipPreview: vi.fn(),
  enrichScanPayload: vi.fn(),
  fetchFileMitreTechniques: vi.fn(),
  VT_REL_PREVIEW_BY_KIND: {},
  VT_REL_SECONDARY_BY_KIND: {},
}));

vi.mock('@/services/storage', () => ({
  storageGet: vi.fn(async () => ({})),
}));

describe('lookupVt private IP guard', () => {
  beforeEach(() => {
    vi.mocked(hasVtApiKey).mockResolvedValue(true);
    vi.mocked(vtFetch).mockReset();
  });

  it('rejects private IPs without calling VT', async () => {
    const ctx: LookupContext = {
      detected: { kind: 'ip', value: '10.0.0.1' },
    };

    const result = await lookupVt(ctx);

    expect(result).toMatchObject({
      integrationId: 'vt',
      status: 'error',
      errorKey: 'errorPrivateIp',
    });
    expect(vtFetch).not.toHaveBeenCalled();
  });

  it('allows public IPs to reach VT', async () => {
    vi.mocked(vtFetch).mockResolvedValue({
      data: {
        id: '8.8.8.8',
        type: 'ip_address',
        attributes: {
          last_analysis_stats: { malicious: 0, suspicious: 0, harmless: 1, undetected: 0 },
        },
      },
    });

    const ctx: LookupContext = {
      detected: { kind: 'ip', value: '8.8.8.8' },
    };

    const result = await lookupVt(ctx);

    expect(result.status).toBe('ok');
    expect(vtFetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(vtFetch).mock.calls[0]?.[0]).toContain('8.8.8.8');
  });
});
