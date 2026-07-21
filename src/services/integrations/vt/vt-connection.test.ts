// VT bağlantı/kota — güvenli-first uç nokta sırası birim testleri.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { integrationRequest } from '@/services/integrations/http';
import { getStoredApiKeyState, storageGet, storageSet } from '@/services/storage';
import { fetchVtQuotas, testVtApiConnection } from '@/services/integrations/vt/vt';

vi.mock('@/services/integrations/http', () => ({
  integrationRequest: vi.fn(),
}));

vi.mock('@/services/storage', () => ({
  storageGet: vi.fn(),
  storageSet: vi.fn(),
  getStoredApiKeyState: vi.fn(),
  getApiKeys: vi.fn(),
}));

const mockedRequest = vi.mocked(integrationRequest);
const mockedStorageGet = vi.mocked(storageGet);
const mockedStorageSet = vi.mocked(storageSet);
const mockedGetStored = vi.mocked(getStoredApiKeyState);

const API_KEY = 'a'.repeat(64);
const HANDLE = 'analyst42';

function meUser(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      id: 'me',
      attributes: {
        first_name: 'Ada',
        last_name: 'Lovelace',
        ...overrides,
      },
    },
  };
}

function quotaPayload(used = 3, allowed = 500) {
  return {
    data: {
      api_requests_daily: { user: { used, allowed } },
      api_requests_monthly: { user: { used: 10, allowed: 1000 } },
    },
  };
}

describe('testVtApiConnection secure-first', () => {
  beforeEach(() => {
    mockedRequest.mockReset();
    mockedStorageGet.mockReset();
    mockedStorageSet.mockReset();
    mockedGetStored.mockReset();
    mockedStorageGet.mockResolvedValue({});
    mockedGetStored.mockResolvedValue({ key: API_KEY, expired: false });
  });

  it('uses /users/me for auth and shows full name when handle is unavailable', async () => {
    mockedRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: '',
      data: meUser(),
      response: { status: 200, ok: true, headers: new Headers() },
    });

    const result = await testVtApiConnection(API_KEY);

    expect(result).toEqual({ ok: true, username: 'Ada Lovelace' });
    expect(mockedRequest).toHaveBeenCalledTimes(1);
    expect(mockedRequest).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://www.virustotal.com/api/v3/users/me' }),
    );
    expect(mockedRequest.mock.calls.some((c) => String(c[0]?.url ?? '').includes(API_KEY))).toBe(
      false,
    );
  });

  it('uses cached handle without key-in-path lookup', async () => {
    mockedStorageGet.mockImplementation(async (keys: string | string[] | null) => {
      const list = Array.isArray(keys) ? keys : keys ? [keys] : [];
      const out: Record<string, unknown> = {};
      if (list.includes('vtUserHandle')) {
        out.vtUserHandle = HANDLE;
      }
      return out;
    });
    mockedRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: '',
      data: meUser(),
      response: { status: 200, ok: true, headers: new Headers() },
    });

    const result = await testVtApiConnection(API_KEY);

    expect(result).toEqual({ ok: true, username: HANDLE });
    expect(mockedRequest).toHaveBeenCalledTimes(1);
  });
});

describe('fetchVtQuotas secure-first cascade', () => {
  beforeEach(() => {
    mockedRequest.mockReset();
    mockedStorageGet.mockReset();
    mockedStorageSet.mockReset();
    mockedGetStored.mockReset();
    mockedStorageGet.mockResolvedValue({});
    mockedGetStored.mockResolvedValue({ key: API_KEY, expired: false });
  });

  it('returns quotas from cached handle before me fallback', async () => {
    mockedStorageGet.mockImplementation(async (keys: string | string[] | null) => {
      const list = Array.isArray(keys) ? keys : keys ? [keys] : [];
      const out: Record<string, unknown> = {};
      if (list.includes('vtUserHandle')) {
        out.vtUserHandle = HANDLE;
      }
      return out;
    });
    mockedRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: '',
      data: quotaPayload(),
      response: { status: 200, ok: true, headers: new Headers() },
    });

    const result = await fetchVtQuotas(API_KEY);

    expect(result.ok).toBe(true);
    expect(result.daily).toEqual({ used: 3, allowed: 500, remaining: 497 });
    expect(mockedRequest).toHaveBeenCalledTimes(1);
    expect(mockedRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: `https://www.virustotal.com/api/v3/users/${encodeURIComponent(HANDLE)}/overall_quotas`,
      }),
    );
  });

  it('returns quota_unavailable when secure routes fail (never key-in-path)', async () => {
    mockedRequest
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        text: '',
        data: null,
        response: { status: 403, ok: false, headers: new Headers() },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: '',
        data: meUser(),
        response: { status: 200, ok: true, headers: new Headers() },
      });

    const result = await fetchVtQuotas(API_KEY);

    expect(result).toEqual({ ok: false, error: 'quota_unavailable' });
    expect(mockedRequest.mock.calls.some((c) => String(c[0]?.url ?? '').includes(API_KEY))).toBe(
      false,
    );
  });
});
