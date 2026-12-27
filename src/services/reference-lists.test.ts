import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/services/http-client', () => ({ integrationRequest: request }));

import {
  getKevIds, LIST_FRESH_MS, LIST_MAX_AGE_MS, LIST_RETRY_MS, matchSpamhausDrop, parseDropList, resetReferenceListsForTests,
} from './reference-lists';

const drop = (rows: [string, string][], records = rows.length) =>
  [...rows.map(([cidr, sblid]) => JSON.stringify({ cidr, sblid, rir: 'ripencc' })),
    JSON.stringify({ type: 'metadata', records })].join('\n') + '\n';
const V4 = drop([['1.10.16.0/20', 'SBL256894'], ['1.19.0.0/16', 'SBL434604']]);
const text = (body: string, ok = true) => ({ ok, status: ok ? 200 : 503, text: body, data: null });
const NOW = Date.parse('2026-12-26T12:00:00Z');

describe('reference lists', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    fakeBrowser.reset();
    vi.stubGlobal('chrome', fakeBrowser);
    resetReferenceListsForTests();
    request.mockReset();
  });

  it('matches locally: the looked-up address is never part of a request', async () => {
    request.mockResolvedValue(text(V4));
    expect(await matchSpamhausDrop('1.10.31.255')).toEqual({
      fetchedAt: NOW, stale: false, match: { cidr: '1.10.16.0/20', sbl: 'SBL256894' },
    });
    expect((await matchSpamhausDrop('1.10.32.0')).match).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(request.mock.calls)).not.toContain('1.10.31.255');
    expect(request.mock.calls[0]![0]).toMatchObject({ url: 'https://www.spamhaus.org/drop/drop_v4.json', redirect: 'error', trackHealth: false });
  });

  it('uses the IPv6 list for IPv6', async () => {
    request.mockResolvedValue(text(drop([['2001:db8::/32', 'SBL1']])));
    expect((await matchSpamhausDrop('2001:db8::5')).match?.sbl).toBe('SBL1');
    expect(request.mock.calls[0]![0].url).toContain('drop_v6.json');
  });

  it('shares one download between concurrent lookups and survives a restart', async () => {
    request.mockResolvedValue(text(V4));
    await Promise.all(['1.10.16.1', '1.19.0.1', '9.9.9.9'].map((ip) => matchSpamhausDrop(ip)));
    resetReferenceListsForTests();
    await matchSpamhausDrop('1.10.16.1');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('refreshes after a day, then falls back to the old copy for up to a week', async () => {
    request.mockResolvedValueOnce(text(V4));
    await matchSpamhausDrop('1.10.16.1');
    request.mockRejectedValue(new Error('offline'));
    vi.setSystemTime(NOW + LIST_FRESH_MS);
    expect(await matchSpamhausDrop('1.10.16.1')).toMatchObject({ stale: true, fetchedAt: NOW, match: { sbl: 'SBL256894' } });
    vi.setSystemTime(NOW + LIST_MAX_AGE_MS);
    await expect(matchSpamhausDrop('1.10.16.1')).rejects.toMatchObject({ errorKey: 'errorReferenceListUnavailable' });
  });

  it('reports a missing list as an error and does not hammer the provider', async () => {
    request.mockResolvedValue(text('', false));
    for (let i = 0; i < 3; i++) {
      await expect(matchSpamhausDrop('9.9.9.9')).rejects.toMatchObject({ errorKey: 'errorReferenceListUnavailable' });
    }
    expect(request).toHaveBeenCalledTimes(1);
    vi.setSystemTime(NOW + LIST_RETRY_MS);
    request.mockResolvedValue(text(V4));
    expect((await matchSpamhausDrop('9.9.9.9')).match).toBeNull();
  });

  it.each([
    ['cut off', V4.split('\n').slice(0, 1).join('\n')],
    ['wrong count', drop([['1.10.16.0/20', 'SBL1']], 5)],
    ['not JSON', '<html></html>'],
    ['bad range', drop([['nonsense', 'SBL1']])],
    ['empty', drop([])],
  ])('rejects a list that is %s', (_name, body) => {
    expect(() => parseDropList(body)).toThrow();
  });

  it('cancels only the wait of the aborted scan', async () => {
    let finish!: (value: unknown) => void;
    request.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const abort = new AbortController();
    const cancelled = matchSpamhausDrop('1.10.16.1', abort.signal);
    const other = matchSpamhausDrop('1.10.16.1');
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    finish(text(V4));
    expect((await other).match?.sbl).toBe('SBL256894');
  });

  it('keeps only KEV ids', async () => {
    request.mockResolvedValue({ ok: true, status: 200, text: '', data: {
      vulnerabilities: [{ cveID: 'CVE-2021-44228', notes: 'long text' }, { cveID: 'bad' }, null] } });
    expect([...(await getKevIds()).ids]).toEqual(['CVE-2021-44228']);
    expect(JSON.stringify(await fakeBrowser.storage.local.get(null))).not.toContain('long text');
    expect(request.mock.calls[0]![0]).toMatchObject({ trackHealth: false });
  });
});
