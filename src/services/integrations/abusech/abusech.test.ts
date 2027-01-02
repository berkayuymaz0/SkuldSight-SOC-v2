import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LookupContext } from '@/services/integrations/types';
import { ABUSECH_SOURCES } from '@/shared/integrations/abusech';

const { request, keyState } = vi.hoisted(() => ({ request: vi.fn(), keyState: vi.fn() }));
vi.mock('@/services/integrations/http', () => ({ integrationRequest: request }));
vi.mock('@/services/storage', () => ({ getStoredApiKeyState: keyState }));

import { abusechThreatLevel, lookupAbusech } from './lookup';
import { queryAbusech } from './client';
import { abusechDate, parseAbusechResponse } from './parse';
import { abusechPlugins } from './plugin';

const domain: LookupContext = { detected: { kind: 'domain', value: 'evil.com' } };
const hash = 'a'.repeat(64);
const threatfox = {
  query_status: 'ok', data: [{ id: '123', ioc: 'evil.com', ioc_type: 'domain', threat_type: 'botnet_cc',
    malware_printable: 'Cobalt Strike', confidence_level: 75, first_seen: '2026-11-01 12:34:56 UTC',
    last_seen: null, reporter: 'researcher', tags: ['c2'] }],
};

function respond(data: unknown, status = 200) {
  request.mockResolvedValue({ ok: status === 200, status, data, text: JSON.stringify(data) });
}

describe('abuse.ch lookups', () => {
  beforeEach(() => {
    request.mockReset();
    keyState.mockReset();
    keyState.mockResolvedValue({ key: 'secret-test-key', expired: false });
  });

  it('normalizes a ThreatFox match, timestamps and signals', async () => {
    respond(threatfox);
    const result = await lookupAbusech('threatfox', domain);
    expect(result).toMatchObject({ status: 'ok', data: {
      signals: { listed: true, threatLevel: 'malicious' },
      detail: { found: true, matches: [{ malware: 'Cobalt Strike', confidence: 75,
        firstSeen: '2026-11-01T12:34:56.000Z', lastSeen: '', reportUrl: 'https://threatfox.abuse.ch/ioc/123/' }] },
    } });
    const opts = request.mock.calls[0]![0];
    expect(opts.url).toBe('https://threatfox-api.abuse.ch/api/v1/');
    expect(JSON.parse(opts.body)).toEqual({ query: 'search_ioc', search_term: 'evil.com', exact_match: true });
    expect(opts.authHeader).toEqual({ name: 'Auth-Key', value: 'secret-test-key' });
    expect(opts.redirect).toBe('error');
    expect(opts.timeoutMs).toBe(12_000);
    expect(opts.url).not.toContain('secret-test-key');
  });

  it('routes URLhaus host/URL and MalwareBazaar hash as form data', async () => {
    respond({ query_status: 'no_results' });
    await queryAbusech('urlhaus', 'evil.com', 'domain', 'key');
    expect(request.mock.calls[0]![0].url).toBe('https://urlhaus-api.abuse.ch/v1/host/');
    expect(request.mock.calls[0]![0].body.toString()).toBe('host=evil.com');
    await queryAbusech('urlhaus', 'https://evil.com/a', 'url', 'key');
    expect(request.mock.calls[1]![0].url).toBe('https://urlhaus-api.abuse.ch/v1/url/');
    expect(request.mock.calls[1]![0].body.get('url')).toBe('https://evil.com/a');
    respond({ query_status: 'hash_not_found' });
    await queryAbusech('malwarebazaar', hash, 'file', 'key');
    expect(request.mock.calls[2]![0].body.get('query')).toBe('get_info');
    expect(request.mock.calls[2]![0].body.get('hash')).toBe(hash);
  });

  it.each([[75, 'malicious'], [50, 'malicious'], [49, 'suspicious'], [10, 'suspicious']] as const)(
    'grades a ThreatFox match with confidence %i as %s', async (confidence, level) => {
      respond({ ...threatfox, data: [{ ...threatfox.data[0], confidence_level: confidence }] });
      const r = await lookupAbusech('threatfox', domain);
      expect(r.data?.signals).toMatchObject({ threatLevel: level, listed: true });
    });

  it('keeps a ThreatFox match without a confidence value malicious', async () => {
    const { confidence_level: _omit, ...row } = threatfox.data[0]!;
    respond({ ...threatfox, data: [row] });
    const r = await lookupAbusech('threatfox', domain);
    expect(r.data?.signals).toMatchObject({ threatLevel: 'malicious' });
  });

  it('grades URLhaus host matches by live status; exact URL matches stay malicious', async () => {
    const hostHit = (status: string) => ({ query_status: 'ok', urls: [
      { url: 'https://evil.com/payload.exe', threat: 'malware_download', url_status: status },
    ] });
    respond(hostHit('online'));
    let r = await lookupAbusech('urlhaus', domain);
    expect(r.data?.signals).toMatchObject({ threatLevel: 'suspicious', listed: true });

    respond(hostHit('offline'));
    r = await lookupAbusech('urlhaus', domain);
    expect(r.data?.signals).toMatchObject({ threatLevel: 'unknown', listed: true });

    respond({ query_status: 'ok', url: 'https://evil.com/payload.exe', threat: 'malware_download', url_status: 'offline' });
    r = await lookupAbusech('urlhaus', { detected: { kind: 'url', value: 'https://evil.com/payload.exe' } });
    expect(r.data?.signals).toMatchObject({ threatLevel: 'malicious', listed: true });
  });

  it('keeps no data neutral for all sources', async () => {
    for (const { id } of ABUSECH_SOURCES) {
      respond({ query_status: id === 'malwarebazaar' ? 'hash_not_found' : 'no_result' });
      const ctx = id === 'malwarebazaar' ? { detected: { kind: 'file' as const, value: hash } } : domain;
      expect(await lookupAbusech(id, ctx)).toMatchObject({ status: 'ok', data: {
        signals: { threatLevel: 'unknown', listed: false }, detail: { found: false, matches: [] },
      } });
    }
  });

  it.each([[400, 'errorAbusechInvalidIoc'], [401, 'errorAbusechUnauthorized'],
    [403, 'errorAbusechUnauthorized'], [404, 'errorAbusechUnavailable'],
    [429, 'errorAbusechRateLimit'], [503, 'errorAbusechUnavailable']])('isolates HTTP %s', async (status, errorKey) => {
    respond({}, status as number);
    expect(await lookupAbusech('threatfox', domain)).toMatchObject({ status: 'error', errorKey });
  });

  it('sanitizes network errors so auth headers cannot appear in results', async () => {
    request.mockRejectedValue(new Error('secret-test-key in a request object'));
    const result = await lookupAbusech('threatfox', domain);
    expect(result).toMatchObject({ status: 'error', errorKey: 'errorAbusechUnavailable' });
    expect(JSON.stringify(result)).not.toContain('secret-test-key');
  });

  it('honors cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    request.mockRejectedValue(controller.signal.reason);
    await expect(lookupAbusech('threatfox', { ...domain, signal: controller.signal })).rejects.toBe(controller.signal.reason);
    expect(request.mock.calls[0]![0].signal).toBe(controller.signal);
  });

  it('rejects private IPs and invalid kinds before network', async () => {
    for (const id of ['threatfox', 'urlhaus'] as const) {
      expect(await lookupAbusech(id, { detected: { kind: 'ip', value: '127.0.0.1' } })).toMatchObject({ status: 'error' });
    }
    expect(await lookupAbusech('malwarebazaar', domain)).toMatchObject({ status: 'skipped' });
    expect(await lookupAbusech('threatfox', { detected: { kind: 'file', value: 'a'.repeat(40) } })).toMatchObject({ status: 'skipped' });
    expect(request).not.toHaveBeenCalled();
  });

  it('returns disabled for missing or expired keys without requests', async () => {
    keyState.mockResolvedValue({ key: '', expired: false });
    expect(await lookupAbusech('threatfox', domain)).toMatchObject({ status: 'disabled', errorKey: 'errorAbusechNoKey' });
    keyState.mockResolvedValue({ key: '', expired: true });
    expect(await lookupAbusech('threatfox', domain)).toMatchObject({ status: 'disabled', errorKey: 'errorAbusechKeyExpired' });
    expect(request).not.toHaveBeenCalled();
  });

  it('tests credentials with an expected no-match and reports authentication failures', async () => {
    respond({ query_status: 'no_result' });
    expect(await abusechPlugins[0]!.testConnection!('key')).toEqual({ ok: true });
    respond({}, 401);
    expect(await abusechPlugins[0]!.testConnection!('key')).toMatchObject({ ok: false, error: 'unauthorized' });
  });
});

describe('abuse.ch parsers', () => {
  it('normalizes URLhaus host matches without making malware URLs clickable', () => {
    const result = parseAbusechResponse('urlhaus', { query_status: 'ok', urls: [
      { url: 'http://evil.com/payload', threat: 'malware_download', url_status: 'offline', date_added: '2026-11-01 00:00:00 UTC', urlhaus_reference: 'https://urlhaus.abuse.ch/url/123/' },
    ] }, 'evil.com', 'domain');
    expect(result).toMatchObject({ found: true, matches: [{ status: 'offline', firstSeen: '2026-11-01T00:00:00.000Z', reportUrl: 'https://urlhaus.abuse.ch/url/123/' }] });
  });

  it('normalizes MalwareBazaar and refuses a mismatched hash', () => {
    const response = { query_status: 'ok', data: [{ sha256_hash: hash, signature: 'Mirai', file_name: 'sample.bin' }] };
    expect(parseAbusechResponse('malwarebazaar', response, hash, 'file')).toMatchObject({ found: true, matches: [{ malware: 'Mirai', fileName: 'sample.bin' }] });
    expect(parseAbusechResponse('malwarebazaar', response, 'b'.repeat(64), 'file').found).toBe(false);
  });

  it('filters unrelated ThreatFox matches and accepts ip:port matches', () => {
    expect(parseAbusechResponse('threatfox', threatfox, 'other.com', 'domain').found).toBe(false);
    const raw = { query_status: 'ok', data: [{ id: '1', ioc: '8.8.8.8:443', ioc_type: 'ip:port', threat_type: 'botnet_cc' }] };
    expect(parseAbusechResponse('threatfox', raw, '8.8.8.8', 'ip').found).toBe(true);
  });

  it('preserves URL path/query case when matching ThreatFox responses', () => {
    const response = (ioc: string) => ({ query_status: 'ok', data: [{ id: '1', ioc, ioc_type: 'url', threat_type: 'botnet_cc' }] });
    expect(parseAbusechResponse('threatfox', response('HTTPS://EXAMPLE.COM/Payload?Token=A'),
      'https://example.com/Payload?Token=A', 'url').found).toBe(true);
    expect(parseAbusechResponse('threatfox', response('https://example.com/Payload'),
      'https://example.com/payload', 'url').found).toBe(false);
    expect(parseAbusechResponse('threatfox', response('https://example.com/payload?Token=A'),
      'https://example.com/payload?token=a', 'url').found).toBe(false);
  });

  it.each([null, '', {}, { query_status: 'ok' }, { query_status: 'ok', data: [null] }, { query_status: 'ok', data: [{}] }])('rejects malformed data %#', raw => {
    expect(() => parseAbusechResponse('threatfox', raw, 'evil.com', 'domain')).toThrow();
  });

  it('does not turn application-level authentication errors into no data', () => {
    expect(() => parseAbusechResponse('threatfox', { query_status: 'auth_failed' }, 'evil.com', 'domain')).toThrow();
  });

  it('accepts an empty successful result and invalid dates safely', () => {
    expect(parseAbusechResponse('threatfox', { query_status: 'ok', data: [] }, 'evil.com', 'domain').found).toBe(false);
    expect(abusechDate('not-a-date')).toBe('');
  });

  const uh = (url: string, url_status = 'offline') => ({ url, url_status, threat: 'malware_download' });
  const tf = (ioc: string, ioc_type: string, confidence_level: unknown = 100) =>
    ({ id: '1', ioc, ioc_type, threat_type: 'botnet_cc', confidence_level });
  const ten = <T>(make: (i: number) => T): T[] => Array.from({ length: 10 }, (_, i) => make(i + 1));

  it('keeps verdict-deciding records when more than ten match', () => {
    const host = parseAbusechResponse('urlhaus', { query_status: 'ok',
      urls: [...ten(i => uh(`http://evil.com/${i}`)), uh('http://evil.com/live', 'online')] }, 'evil.com', 'domain');
    expect(host.matches).toHaveLength(10);
    expect(host.matches[0]).toMatchObject({ status: 'online' });
    expect(abusechThreatLevel('urlhaus', 'domain', host)).toBe('suspicious');
    const ip = parseAbusechResponse('threatfox', { query_status: 'ok',
      data: [...ten(i => tf(`8.8.8.8:${i}`, 'ip:port', 25)), tf('8.8.8.8:443', 'ip:port', 100)] }, '8.8.8.8', 'ip');
    expect(abusechThreatLevel('threatfox', 'ip', ip)).toBe('malicious');
  });

  it('skips unreadable rows but never reports them as no data', () => {
    const bad = uh('http://evil.com:99999/b');
    expect(parseAbusechResponse('urlhaus', { query_status: 'ok', urls: [bad, uh('http://evil.com/a', 'online')] },
      'evil.com', 'domain').matches).toHaveLength(1);
    expect(() => parseAbusechResponse('urlhaus', { query_status: 'ok', urls: [bad] }, 'evil.com', 'domain')).toThrow();
    expect(parseAbusechResponse('threatfox', { query_status: 'ok', data: [tf('evil.com', 'domain'), tf('https://evil.com/a', 'url')] },
      'https://evil.com/a', 'url').matches).toHaveLength(1);
  });

  it.each(['[2606:4700::1111]:443', '2606:4700:0::1111:443'])('matches ThreatFox IPv6 record %s', ioc => {
    const raw = { query_status: 'ok', data: [tf(ioc, 'ip:port')] };
    expect(parseAbusechResponse('threatfox', raw, '2606:4700::1111', 'ip').found).toBe(true);
    expect(parseAbusechResponse('threatfox', raw, '2606:4700::1112', 'ip').found).toBe(false);
  });

  it('reads string confidence, payload family and the documented status typo', () => {
    const weak = parseAbusechResponse('threatfox', { query_status: 'ok', data: [tf('evil.com', 'domain', '25')] }, 'evil.com', 'domain');
    expect(abusechThreatLevel('threatfox', 'domain', weak)).toBe('suspicious');
    expect(parseAbusechResponse('urlhaus', { query_status: 'ok', ...uh('http://evil.com/a'),
      payloads: [{ signature: null }, { signature: 'Emotet' }] }, 'http://evil.com/a', 'url').matches[0]!.malware).toBe('Emotet');
    expect(parseAbusechResponse('urlhaus', { query_staus: 'ok', urls: [uh('http://evil.com/a')] }, 'evil.com', 'domain').found).toBe(true);
  });

  it.each([['unknown_auth_key', 'errorAbusechUnauthorized'], ['illegal_search_term', 'errorAbusechInvalidIoc'],
    ['http_post_expected', 'errorAbusechMalformed']])('maps status %s to %s', (query_status, errorKey) => {
    expect(() => parseAbusechResponse('threatfox', { query_status }, 'evil.com', 'domain'))
      .toThrow(expect.objectContaining({ errorKey }));
  });
});

describe('abuse.ch request normalization', () => {
  beforeEach(() => {
    request.mockReset();
    keyState.mockResolvedValue({ key: 'secret-test-key', expired: false });
  });

  it('queries URLs without fragment and with a lowercase host, keeping path case', async () => {
    respond({ query_status: 'ok', url: 'http://evil.com/Path?Q=A', url_status: 'online' });
    const result = await queryAbusech('urlhaus', 'http://EVIL.com/Path?Q=A#frag', 'url', 'key');
    expect(request.mock.calls[0]![0].body.get('url')).toBe('http://evil.com/Path?Q=A');
    expect(result.found).toBe(true);
  });

  it('skips URLhaus for IPv6 instead of reporting an invalid indicator', async () => {
    expect(await lookupAbusech('urlhaus', { detected: { kind: 'ip', value: '2606:4700::1111' } }))
      .toMatchObject({ status: 'skipped' });
    expect(request).not.toHaveBeenCalled();
  });
});
