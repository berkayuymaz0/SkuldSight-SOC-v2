import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeIntegrationLookups, peerData } from '@/services/scan/result';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import type { KeylessSourceId } from '@/shared/integrations/keyless';

const { request, kev, drop } = vi.hoisted(() => ({ request: vi.fn(), kev: vi.fn(), drop: vi.fn() }));
vi.mock('@/services/integrations/http', () => ({ integrationRequest: request }));
vi.mock('@/services/reference-lists', () => ({ getKevIds: kev, matchSpamhausDrop: drop }));

import { lookupKeyless } from './lookup';

const IP = '185.220.101.4';
const MD5 = '44d88612fea8a8f36de82e1278abb02f';
const LIST_TIME = Date.parse('2026-12-26T08:00:00Z');
const ip = (id: KeylessSourceId, value = IP, signal?: AbortSignal) =>
  lookupKeyless(id, { detected: { kind: 'ip', value }, signal });
const file = (value = MD5) => lookupKeyless('hashlookup', { detected: { kind: 'file', value } });
const respond = (data: unknown, status = 200) =>
  request.mockResolvedValue({ ok: status === 200, status, data, text: '' });
const shodan = (over = {}) => ({ ip: IP, ports: [80, 443], hostnames: ['a.example'], tags: ['tor'], cpes: [], vulns: [], ...over });
const isc = (over = {}) => ({ ip: { number: IP, count: null, attacks: null, as: 60729, asname: 'ZWIEBELFREUN', ascountry: 'DE',
  network: '185.220.101.0/24', ...over } });

beforeEach(() => {
  request.mockReset(); kev.mockReset(); drop.mockReset();
  kev.mockResolvedValue({ ids: new Set(['CVE-2019-0001']), fetchedAt: LIST_TIME, stale: false });
});

describe('keyless sources: shared behaviour', () => {
  it('sends nothing to new third parties until the user turns them on', () => {
    for (const id of ['internetdb', 'hashlookup', 'dshield', 'layer3intel']) expect(getCatalogEntry(id)!.enabledByDefault).toBe(false);
    expect(getCatalogEntry('spamhaus')!.enabledByDefault).toBe(true);
  });

  it.each(['internetdb', 'dshield', 'layer3intel', 'spamhaus'] as const)('%s never sends a private address', async (id) => {
    for (const value of ['10.0.0.5', '192.168.1.1', '127.0.0.1']) {
      expect(await ip(id, value)).toMatchObject({ status: 'error' });
    }
    expect(request).not.toHaveBeenCalled();
    expect(drop).not.toHaveBeenCalled();
  });

  it.each([[429, 'errorKeylessRateLimit'], [422, 'errorKeylessInvalidIoc'], [500, 'errorKeylessUnavailable'], [403, 'errorKeylessUnavailable']])(
    'HTTP %s becomes %s and leaves other results alone', async (status, errorKey) => {
      respond({ detail: 'x' }, status);
      const row = await ip('internetdb');
      expect(row).toMatchObject({ status: 'error', errorKey });
      const merged = mergeIntegrationLookups(IP, 'ip', [row, {
        integrationId: 'vt', status: 'ok', data: peerData({ stats: { harmless: 1 } }, { threatLevel: 'clean' }),
      }]);
      expect(merged.ok).toBe(true);
    });

  it('separates "no data" from a 404 page that is not the API', async () => {
    respond({ detail: 'No information available' }, 404);
    expect(await ip('internetdb')).toMatchObject({ status: 'ok', data: { signals: { threatLevel: 'unknown' }, detail: { found: false } } });
    respond(null, 404);
    expect(await ip('internetdb')).toMatchObject({ status: 'error', errorKey: 'errorKeylessMalformed' });
  });

  it('rejects answers about another indicator', async () => {
    respond(shodan({ ip: '9.9.9.9' }));
    expect(await ip('internetdb')).toMatchObject({ errorKey: 'errorKeylessMalformed' });
    respond({ MD5: 'F'.repeat(32), FileName: 'x' });
    expect(await file()).toMatchObject({ errorKey: 'errorKeylessMalformed' });
    // What ISC really returns for a spelling it does not know.
    respond({ ip: { number: false, count: 495_665, attacks: 3 } });
    expect(await ip('dshield')).toMatchObject({ errorKey: 'errorKeylessMalformed' });
  });

  it('reports timeouts and passes cancellation on', async () => {
    request.mockRejectedValue(Object.assign(new Error('Provider request timed out'), { name: 'TimeoutError' }));
    expect(await ip('dshield')).toMatchObject({ errorKey: 'errorPeerTimeout' });
    const abort = new AbortController();
    abort.abort();
    request.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await expect(ip('internetdb', IP, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('skips kinds a source does not cover', async () => {
    const domain = { detected: { kind: 'domain' as const, value: 'example.com' } };
    for (const id of ['internetdb', 'hashlookup', 'dshield', 'layer3intel', 'spamhaus'] as const) {
      expect((await lookupKeyless(id, domain)).status).toBe('skipped');
    }
  });
});

describe('Shodan InternetDB', () => {
  it('puts exploited CVEs first, caps the list and gives no verdict', async () => {
    const vulns = [...Array.from({ length: 14 }, (_, i) => `CVE-2024-${1000 + i}`), 'CVE-2019-0001', 'junk', 'CVE-2024-1000'];
    respond(shodan({ vulns }));
    const row = await ip('internetdb');
    expect(row).toMatchObject({ status: 'ok', data: { signals: { threatLevel: 'unknown' },
      detail: { found: true, ports: [80, 443], cveCount: 15, kev: ['CVE-2019-0001'], kevCount: 1, kevState: 'fresh' } } });
    const { cves } = (row.data as { detail: { cves: string[] } }).detail;
    expect(cves).toHaveLength(10);
    expect(cves[0]).toBe('CVE-2019-0001');
    expect(cves[1]).toBe('CVE-2024-1013');
  });

  it('still shows CVEs, unmarked, when the KEV list is missing', async () => {
    kev.mockRejectedValue(new Error('no list'));
    respond(shodan({ vulns: ['CVE-2019-0001'] }));
    expect(await ip('internetdb')).toMatchObject({ status: 'ok', data: { detail: { cves: ['CVE-2019-0001'], kev: [], kevState: 'unavailable' } } });
  });

  it('does not fetch the KEV list when there is no CVE', async () => {
    respond(shodan());
    await ip('internetdb');
    expect(kev).not.toHaveBeenCalled();
  });
});

describe('CIRCL hashlookup', () => {
  it.each([[MD5, 'md5', 'MD5'], ['a'.repeat(40), 'sha1', 'SHA-1'], ['b'.repeat(64), 'sha256', 'SHA-256']])(
    'asks for %s under /%s', async (hash, path, field) => {
      respond({ [field]: hash.toUpperCase(), FileName: 'kernel32.dll', ProductCode: { ProductName: 'Windows' }, db: 'nsrl_modern_rds' });
      expect(await file(hash)).toMatchObject({ status: 'ok', data: { signals: { threatLevel: 'unknown' },
        detail: { found: true, fileName: 'kernel32.dll', product: 'Windows', knownMalicious: '' } } });
      expect(request.mock.calls[0]![0]).toMatchObject({
        url: `https://hashlookup.circl.lu/lookup/${path}/${hash}`, redirect: 'error' });
    });

  it('treats KnownMalicious as suspicious, not malicious', async () => {
    respond({ MD5: MD5.toUpperCase(), FileName: 'eicar.com', KnownMalicious: 'malshare.com' });
    expect(await file()).toMatchObject({ data: { signals: { threatLevel: 'suspicious' }, detail: { knownMalicious: 'malshare.com' } } });
  });
});

describe('SANS ISC', () => {
  it('keeps list membership informational', async () => {
    respond(isc({ count: 33, attacks: 4, mindate: '2026-01-02', maxdate: '2026-12-25',
      ssh: { attempts: 33, end: '2021-07-28' },
      threatfeeds: { talos: { lastseen: '2026-10-25' }, torexit: { lastseen: '2026-12-26' } } }));
    expect(await ip('dshield')).toMatchObject({ data: { signals: { threatLevel: 'unknown' }, detail: {
      found: true, reports: 33, targets: 4, sshAttempts: 33, sshLastSeen: '2021-07-28', torExitSeen: '2026-12-26',
      feeds: ['torexit (2026-12-26)', 'talos (2026-10-25)'], asn: 'AS60729 ZWIEBELFREUN', country: 'DE' } } });
  });

  it('has no data for an address without activity', async () => {
    respond(isc());
    expect(await ip('dshield')).toMatchObject({ status: 'ok', data: { detail: { found: false } } });
  });

  it('never asks about IPv6', async () => {
    expect((await ip('dshield', '2606:4700:4700::1111')).status).toBe('skipped');
    expect(request).not.toHaveBeenCalled();
  });
});

describe('Spamhaus DROP', () => {
  it('is suspicious on a match and never "clean" without one', async () => {
    drop.mockResolvedValueOnce({ fetchedAt: LIST_TIME, stale: false, match: { cidr: '185.220.0.0/16', sbl: 'SBL1' } });
    expect(await ip('spamhaus')).toMatchObject({ data: { signals: { threatLevel: 'suspicious', listed: true },
      detail: { listed: true, cidr: '185.220.0.0/16', sbl: 'SBL1', listDate: '2026-12-26' } } });
    drop.mockResolvedValueOnce({ fetchedAt: LIST_TIME, stale: true, match: null });
    expect(await ip('spamhaus')).toMatchObject({ data: { signals: { threatLevel: 'unknown', listed: false }, detail: { stale: true } } });
  });

  it('a missing list is an error, not "not listed"', async () => {
    drop.mockRejectedValue(Object.assign(new Error('x'), { errorKey: 'errorReferenceListUnavailable' }));
    expect(await ip('spamhaus')).toMatchObject({ status: 'error', errorKey: 'errorReferenceListUnavailable' });
  });
});

describe('Layer3 Intel Open API', () => {
  const answer = {
    ip: IP, type: 'datacenter_proxy',
    risk: { score: 95, level: 'critical', reasons: ['datacenter_proxy', 'drop_listed'] },
    flags: { proxy: true, vpn: false, tor: true, hosting: true },
    network: { asn: 60729, name: 'Example Network' }, location: { country: 'DE' },
  };

  const publicPage = (ip: string, risk: string, activity = '') => `
    <link rel="canonical" href="https://layer3intel.com/context/${ip}" />
    <main><div>Data as of <time>Jan 2, 2027</time></div>
      <dl><div><dt>Type</dt><dd>Mobile</dd></div>
      <div><dt title="Score">Risk</dt><dd><div>${risk}</div></dd></div>
      <div><dt>Proxy exit</dt><dd>${activity}</dd></div></dl></main>`;
  const report = (html: string) => request.mockResolvedValueOnce({ ok: true, status: 200, data: null, text: html });

  it.each([
    [38, 'Former', false, 2, 64],
    [94, 'Active', true, 12, 49],
  ] as const)('uses the public proxy score %i and separates the Open score', async (score, status, active, days, observations) => {
    request.mockResolvedValueOnce({ ok: true, status: 200, data: { ...answer, type: 'mobile', risk: { score: 10, level: 'low' },
      sharing: 'mobile', network: { prefix: '46.106.172.0/22', rpki: 'valid' }, location: { city: 'Şişli', region: 'Istanbul', country: 'TR' } } });
    report(publicPage(IP, `<strong>${score}</strong><span> / 100 · </span>${status} residential proxy exit <span>live residential-proxy score</span>`,
      `<div>Seen in the past week · ${days} of 30 days · ${observations} observations</div>
      <div>Example and 17 more pools · <a href="#activity">Day by day</a></div>`));
    expect(await ip('layer3intel')).toMatchObject({ status: 'ok', data: { detail: {
      score: 10, reportScore: score, proxyScore: score, residentialProxy: active, daysSeen30: days, observations,
      providers: 'Example and 17 more pools', city: 'Şişli', region: 'Istanbul', sharing: 'mobile',
      prefix: '46.106.172.0/22', rpki: 'valid', reportDate: 'Jan 2, 2027',
    } } });
    expect(request).toHaveBeenNthCalledWith(2, expect.objectContaining({
      url: `https://layer3intel.com/context/${IP}`, responseType: 'html', redirect: 'error', retry: false,
    }));
  });

  it('falls back to Open API when the report fails, changes shape or names another address', async () => {
    for (const body of ['', publicPage('1.1.1.1', '94 / 100 · High'), publicPage(IP, '101 / 100 · Low'), '<main>blocked</main>']) {
      request.mockResolvedValueOnce({ ok: true, status: 200, data: answer });
      report(body);
      expect((await ip('layer3intel')).data?.detail).not.toHaveProperty('reportScore');
    }
    request.mockResolvedValueOnce({ ok: true, status: 200, data: answer }).mockRejectedValueOnce(new Error('offline'));
    expect(await ip('layer3intel')).toMatchObject({ status: 'ok', data: { detail: { score: 95 } } });
  });

  it('retains zero in a non-proxy report', async () => {
    request.mockResolvedValueOnce({ ok: true, status: 200, data: answer });
    report(publicPage(IP, '0 / 100 · Low'));
    const result = await ip('layer3intel');
    expect(result.data?.detail).toMatchObject({ reportScore: 0, reportLabel: 'Low' });
    expect(result.data?.detail).not.toHaveProperty('proxyScore');
  });

  it('keeps risk as context and sends only the public IPv4 to the two sources', async () => {
    respond(answer);
    const signal = new AbortController().signal;
    expect(await ip('layer3intel', IP, signal)).toMatchObject({
      status: 'ok', data: { signals: { threatLevel: 'unknown' }, detail: {
        ok: true, found: true, indicator: IP, score: 95, level: 'critical', addressType: 'datacenter_proxy',
        flags: ['proxy', 'tor', 'hosting'], reasons: ['datacenter_proxy', 'drop_listed'],
        asn: 'AS60729', network: 'Example Network', country: 'DE',
      } },
    });
    expect(request).toHaveBeenNthCalledWith(1, expect.objectContaining({
      id: 'layer3intel', url: `https://api.layer3intel.com/open/${IP}`,
      headers: { Accept: 'application/json' }, redirect: 'error', signal,
    }));
  });

  it('keeps a zero score and accepts addresses without network metadata', async () => {
    respond({ ip: IP, type: 'residential', risk: { score: 0, level: 'low', reasons: [] } });
    expect(await ip('layer3intel')).toMatchObject({ status: 'ok', data: { detail: { found: true, score: 0, asn: '' } } });
  });

  it('keeps subnet activity separate from an individual residential IP', async () => {
    respond({ ...answer, type: 'residential', flags: { proxy: false },
      proxy_map: { exits_24: 47, always_on_24: 0 },
      privacy: { operators: [{ name: 'Example Relay' }, null, { name: 'Example Relay' }] } });
    const row = await ip('layer3intel');
    expect(row).toMatchObject({ data: { detail: { exits24: 47, alwaysOn24: 0, operators: ['Example Relay'] } } });
    expect(row.data?.detail).not.toHaveProperty('residentialProxy');
  });

  it.each([true, false])('preserves explicit residential proxy status %s', async (active) => {
    respond({ ...answer, flags: { residential_proxy: active }, proxy_map: { exits_24: 0, always_on_24: 0 } });
    expect(await ip('layer3intel')).toMatchObject({ data: { detail: {
      residentialProxy: active, exits24: 0, alwaysOn24: 0,
    } } });
  });

  it('omits malformed counts instead of treating them as zero', async () => {
    for (const map of [{ exits_24: 257 }, { exits_24: -1 }, { exits_24: '0' }, { exits_24: 1.5 }]) {
      respond({ ...answer, proxy_map: map });
      expect((await ip('layer3intel')).data?.detail).not.toHaveProperty('exits24');
    }
    respond({ ...answer, proxy_map: { exits_24: 2, always_on_24: 3 } });
    expect((await ip('layer3intel')).data?.detail).not.toHaveProperty('alwaysOn24');
  });

  it('skips IPv6 without a request', async () => {
    expect(await ip('layer3intel', '2606:4700:4700::1111')).toMatchObject({ status: 'skipped' });
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects mismatched, missing and out-of-range risk data', async () => {
    for (const data of [{ ...answer, ip: '8.8.8.8' }, {}, null, ...[-1, 101, 0.5, '0', null].map(score =>
      ({ ...answer, risk: { ...answer.risk, score } }))]) {
      respond(data);
      expect(await ip('layer3intel')).toMatchObject({ status: 'error', errorKey: 'errorKeylessMalformed' });
    }
  });

  it('isolates throttling and network failure', async () => {
    respond({}, 429);
    expect(await ip('layer3intel')).toMatchObject({ status: 'error', errorKey: 'errorKeylessRateLimit' });
    request.mockRejectedValue(new Error('offline'));
    expect(await ip('layer3intel')).toMatchObject({ status: 'error', errorKey: 'errorKeylessUnavailable' });
  });
});
