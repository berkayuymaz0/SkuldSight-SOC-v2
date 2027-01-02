// VT peer lookup — private IP guard birim testleri.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { lookupVt } from './lookup';
import { vtFetch } from '@/services/integrations/vt';
import { getStoredApiKeyState } from '@/services/storage';
import type { LookupContext } from '@/services/integrations/types';

vi.mock('@/services/integrations/vt', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/integrations/vt')>();
  return {
    ...actual,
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
  getStoredApiKeyState: vi.fn(async () => ({ key: 'test-key', expired: false })),
}));

describe('lookupVt private IP guard', () => {
  beforeEach(() => {
    vi.mocked(getStoredApiKeyState).mockResolvedValue({ key: 'test-key', expired: false });
    vi.mocked(vtFetch).mockReset();
  });

  it('surfaces errorVtKeyExpired when stored key TTL elapsed', async () => {
    vi.mocked(getStoredApiKeyState).mockResolvedValue({ key: '', expired: true });
    const result = await lookupVt({ detected: { kind: 'ip', value: '8.8.8.8' } });
    expect(result).toMatchObject({
      integrationId: 'vt',
      status: 'disabled',
      errorKey: 'errorVtKeyExpired',
      errorVars: { days: expect.any(Number) },
    });
    expect(vtFetch).not.toHaveBeenCalled();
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

  it('keeps a non-404 VT error whose body mentions "not found" as an error', async () => {
    const err = Object.assign(new Error('<html><h1>404 Not Found</h1> upstream gateway</html>'), {
      vtStatus: 503,
      errorKey: 'errorVtGeneric',
      errorVars: { status: '503', detail: '' },
      iocKind: 'domain',
    });
    vi.mocked(vtFetch).mockRejectedValue(err);

    const result = await lookupVt({ detected: { kind: 'domain', value: 'example.com' } });

    expect(result.status).toBe('error');
    expect(result.errorKey).toBe('errorVtGeneric');
  });

  it('treats VT HTTP 404 as ok empty (not API error)', async () => {
    const err = Object.assign(new Error('NotFoundError'), {
      vtStatus: 404,
      errorKey: 'errorVtNotFound',
      errorVars: { kind: 'file' },
      iocKind: 'file',
    });
    vi.mocked(vtFetch).mockRejectedValue(err);

    const ctx: LookupContext = {
      detected: {
        kind: 'file',
        value: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
    };

    const result = await lookupVt(ctx);

    expect(result).toMatchObject({
      integrationId: 'vt',
      status: 'ok',
    });
    expect(result.errorKey).toBeUndefined();
    expect(result.data).toMatchObject({
      detail: { vtNotFound: true, vtNotFoundKind: 'file' },
    });
  });

  it('treats ky HTTPError-style 404 message as ok empty', async () => {
    const err = Object.assign(new Error('Request failed with status code 404: GET https://www.virustotal.com/api/v3/files/abc'), {
      name: 'HTTPError',
    });
    vi.mocked(vtFetch).mockRejectedValue(err);

    const result = await lookupVt({
      detected: {
        kind: 'file',
        value: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      },
    });

    expect(result.status).toBe('ok');
    expect(result.errorKey).toBeUndefined();
    expect(result.data).toMatchObject({
      detail: { vtNotFound: true, vtNotFoundKind: 'file' },
    });
  });
});
