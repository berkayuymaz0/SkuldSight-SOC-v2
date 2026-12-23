import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { request, keyState } = vi.hoisted(() => ({ request: vi.fn(), keyState: vi.fn() }));
vi.mock('@/services/integrations/http', () => ({ integrationRequest: request }));
vi.mock('@/services/storage', () => ({ getStoredApiKeyState: keyState }));

import {
  enrichAbuseForIp,
  resetAbuseReportsCooldownForTests,
  runAbuseLookup,
  testAbuseApiConnection,
} from './abuse';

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

describe('AbuseIPDB optional /reports breakdown', () => {
  const check = { data: { ipAddress: '8.8.8.8', abuseConfidenceScore: 100, totalReports: 900, lastReportedAt: '2026-12-01T00:00:00+00:00' } };
  const reply = (status: number, payload: unknown, headers: Record<string, string> = {}) => ({
    ok: status === 200, status, data: payload, text: JSON.stringify(payload),
    response: { status, ok: status === 200, headers: new Headers(headers) },
  });
  const paths = () => request.mock.calls.map(([o]) => new URL((o as { url: string }).url).pathname.split('/').pop());
  const lookup = (key = 'key') => runAbuseLookup('8.8.8.8', key, 30, 180, true);

  beforeEach(() => { request.mockReset(); resetAbuseReportsCooldownForTests(); });
  afterEach(() => vi.useRealTimers());

  it('returns the breakdown when both endpoints answer', async () => {
    request.mockResolvedValueOnce(reply(200, check)).mockResolvedValueOnce(reply(200, { data: { total: 40, results: [
      { reportedAt: '2026-12-10T00:00:00+00:00', categories: [18, 22] }, { reportedAt: '2026-12-09T00:00:00+00:00', categories: [22] },
    ] } }));
    const result = await lookup();
    expect(result).toMatchObject({ score: 100, windowReportTotal: 40, fetchedReports: 2, lastReportedAt: '2026-12-10T00:00:00+00:00',
      categoryBreakdown: [{ categoryId: 22, count: 2 }, { categoryId: 18, count: 1 }] });
    expect(result.reportsUnavailable).toBeUndefined();
  });

  it.each([
    ['quota', () => Promise.resolve(reply(429, { errors: [{ detail: 'limit' }] }, { 'Retry-After': '29241' }))],
    ['server error', () => Promise.resolve(reply(503, {}))],
    ['network failure', () => Promise.reject(new Error('Provider request failed'))],
    ['malformed body', () => Promise.resolve(reply(200, { data: {} }))],
  ])('keeps the score when /reports fails (%s) and does not fabricate zero reports', async (_label, second) => {
    request.mockResolvedValueOnce(reply(200, check)).mockImplementationOnce(second);
    const result = await lookup();
    expect(result).toMatchObject({ ok: true, score: 100, totalReports: 900, includeReports: true, reportsUnavailable: true, lastReportedAt: check.data.lastReportedAt });
    expect(result.windowReportTotal).toBeUndefined();
    expect(request.mock.calls[0]![0]).not.toMatchObject({ trackHealth: false });
    expect(request.mock.calls[1]![0]).toMatchObject({ trackHealth: false });
  });

  it('stops calling /reports until Retry-After passes, per API key', async () => {
    vi.useFakeTimers();
    request.mockImplementation(async (o: { url: string }) => o.url.includes('/reports')
      ? reply(429, {}, { 'Retry-After': '3600' }) : reply(200, check));
    await lookup(); await lookup();
    expect(paths()).toEqual(['check', 'reports', 'check']);
    await lookup('other-key');
    expect(paths().filter(p => p === 'reports')).toHaveLength(2);
    resetAbuseReportsCooldownForTests(); request.mockClear();
    await lookup(); vi.advanceTimersByTime(3_601_000); await lookup();
    expect(paths()).toEqual(['check', 'reports', 'check', 'reports']);
  });

  it('propagates a user abort during /reports', async () => {
    const controller = new AbortController();
    request.mockResolvedValueOnce(reply(200, check)).mockImplementationOnce(async () => {
      controller.abort(); throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    });
    await expect(runAbuseLookup('8.8.8.8', 'key', 30, 180, true, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('leaves the window total unset when reports were not requested', async () => {
    request.mockResolvedValueOnce(reply(200, check));
    const result = await runAbuseLookup('8.8.8.8', 'key', 30, 90, false);
    expect(result.windowReportTotal).toBeUndefined();
    expect(result.reportsUnavailable).toBeUndefined();
  });

  it('still fails when /check itself is refused, keeping the status for non-JSON bodies', async () => {
    request.mockResolvedValue({ ...reply(429, null), text: '<html>' });
    await expect(lookup()).rejects.toMatchObject({ errorKey: 'errorAbuseRateLimit' });
    request.mockResolvedValue(reply(401, { errors: [{ detail: 'Your API key is either missing, incorrect, or revoked.' }] }));
    expect(await testAbuseApiConnection('bad')).toMatchObject({ ok: false, error: 'unauthorized' });
  });
});
