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

  it('never shows the profile of the VirusTotal user whose id is "me" as the key owner', async () => {
    mockedRequest.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: '',
      data: meUser(),
      response: { status: 200, ok: true, headers: new Headers() },
    });

    const result = await testVtApiConnection(API_KEY);

    expect(result).toEqual({ ok: true });
    expect(mockedStorageSet).not.toHaveBeenCalled();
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

  it('never asks for the quota of the user "me", nor uses one from that profile', async () => {
    mockedRequest.mockResolvedValue({
      ok: true,
      status: 200,
      text: '',
      data: meUser({ quotas: { api_requests_daily: { used: 1, allowed: 500 } } }),
      response: { status: 200, ok: true, headers: new Headers() },
    });

    expect(await fetchVtQuotas(API_KEY)).toEqual({ ok: false, error: 'quota_unavailable' });
    expect(mockedRequest.mock.calls.some((c) => c[0].url.includes('/users/me/'))).toBe(false);
  });

  it('returns quota_unavailable when secure routes fail (never key-in-path)', async () => {
    mockedRequest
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

describe('with a user name from Options', () => {
  const OTHER = 'b'.repeat(64);
  const reply = (status: number, data: unknown, text = '') => ({
    ok: status === 200, status, text, data, response: { status, ok: status === 200, headers: new Headers() },
  });
  const notFound = reply(404, undefined, '{"error":{"code":"NotFoundError","message":"x"}}');
  /** Answers by path; `profile` is what VirusTotal returns for the typed name. */
  const serve = (profile: ReturnType<typeof reply>, quotas = reply(200, quotaPayload())) =>
    mockedRequest.mockImplementation((async ({ url }: { url: string }) =>
      url.endsWith('/overall_quotas') ? quotas : url.endsWith('/users/me') ? reply(200, meUser()) : profile) as never);
  const urls = () => mockedRequest.mock.calls.map((c) => c[0].url.replace('https://www.virustotal.com/api/v3', ''));

  beforeEach(() => {
    mockedRequest.mockReset();
    mockedStorageGet.mockReset();
    mockedStorageGet.mockResolvedValue({ vtUsername: HANDLE });
    mockedGetStored.mockResolvedValue({ key: API_KEY, expired: false });
  });

  it.each([
    ['the profile carries this key', { apikey: API_KEY }, { ok: true, username: HANDLE }],
    ['VirusTotal shows the owner-only quotas', { quotas: {} }, { ok: true, username: HANDLE }],
    ['the profile carries another key', { apikey: OTHER, quotas: {} }, { ok: true, usernameUnverified: true }],
    ['only the public profile is visible', {}, { ok: true, usernameUnverified: true }],
  ])('%s', async (_name, attributes, expected) => {
    serve(reply(200, { data: { id: HANDLE, attributes } }));
    expect(await testVtApiConnection()).toEqual(expected);
    expect(urls()).toEqual(['/users/me', `/users/${HANDLE}`]);
  });

  it('reports a name VirusTotal does not know, but not one it could not look up', async () => {
    serve(notFound);
    expect(await testVtApiConnection()).toEqual({ ok: true, usernameUnverified: true });
    serve(reply(503, undefined));
    expect(await testVtApiConnection()).toEqual({ ok: true });
    serve(reply(403, undefined, '<html>blocked</html>'));
    expect(await testVtApiConnection()).toEqual({ ok: true });
  });

  it('still accepts the key when the name lookup is cut off', async () => {
    mockedRequest.mockImplementation((async ({ url }: { url: string }) => {
      if (url.endsWith('/users/me')) return reply(200, meUser());
      throw new Error('dropped');
    }) as never);
    expect(await testVtApiConnection()).toEqual({ ok: true });
  });

  it('reads the quota of that user with one request', async () => {
    serve(notFound);
    expect(await fetchVtQuotas()).toMatchObject({ ok: true, daily: { remaining: 497 } });
    expect(urls()).toEqual([`/users/${HANDLE}/overall_quotas`]);
  });

  it('never puts a stored value that is no user name into a path', async () => {
    mockedStorageGet.mockResolvedValue({ vtUsername: OTHER });
    serve(notFound);
    await testVtApiConnection();
    await fetchVtQuotas();
    expect(new Set(urls())).toEqual(new Set(['/users/me']));
  });
});
