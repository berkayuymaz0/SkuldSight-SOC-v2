import { beforeEach, describe, expect, it, vi } from 'vitest';

const { request, keyState } = vi.hoisted(() => ({ request: vi.fn(), keyState: vi.fn() }));
vi.mock('@/services/integrations/http', () => ({ integrationRequest: request }));
vi.mock('@/services/storage', () => ({ getStoredApiKeyState: keyState }));

import { enrichAbuseForIp, runAbuseLookup, testAbuseApiConnection } from './abuse';

function respond(payload: unknown) {
  request.mockResolvedValue({ ok: true, status: 200, data: payload, text: JSON.stringify(payload) });
}

describe('AbuseIPDB response validation', () => {
  beforeEach(() => {
    request.mockReset(); keyState.mockReset();
    keyState.mockResolvedValue({ key: 'mock-key', expired: false });
  });

  it.each([null, {}, { data: {} }, { data: null }, { data: [] },
    ...[null, '0', false, -1, 101, NaN, Infinity].map(abuseConfidenceScore => ({ data: { abuseConfidenceScore } })),
  ])('rejects malformed check responses instead of returning a successful clean result %#', async payload => {
    respond(payload);
    expect(await enrichAbuseForIp('8.8.8.8', { abuseFlags: { includeReports: false, maxAgeInDays: 30, overallDays: 90 } }))
      .toMatchObject({ ok: false, errorKey: 'errorAbuseGeneric' });
  });

  it('keeps a genuine zero score valid', async () => {
    respond({ data: { ipAddress: '8.8.8.8', abuseConfidenceScore: 0, totalReports: 0 } });
    expect(await runAbuseLookup('8.8.8.8', 'key', 30, 90, false)).toMatchObject({ ok: true, score: 0, totalReports: 0 });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('rejects a result belonging to a different or invalid IP', async () => {
    for (const ipAddress of ['1.1.1.1', 'not-an-ip']) {
      respond({ data: { ipAddress, abuseConfidenceScore: 100 } });
      await expect(runAbuseLookup('8.8.8.8', 'key', 30, 90, false)).rejects.toMatchObject({ errorKey: 'errorAbuseGeneric' });
    }
  });

  it('accepts equivalent IPv6 notation in the response', async () => {
    respond({ data: { ipAddress: '2606:4700:4700:0:0:0:0:1111', abuseConfidenceScore: 0 } });
    expect(await runAbuseLookup('2606:4700:4700::1111', 'key', 30, 90, false)).toMatchObject({ ok: true, score: 0 });
  });

  it('does not report a successful connection for a malformed HTTP 200 payload', async () => {
    respond({});
    expect(await testAbuseApiConnection('key')).toMatchObject({ ok: false });
    respond({ data: { ipAddress: '1.1.1.1', abuseConfidenceScore: 0 } });
    expect(await testAbuseApiConnection('key')).toEqual({ ok: true });
  });
});
