import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LookupContext } from '@/services/integrations/types';
import { ABUSECH_SOURCES } from '@/shared/integrations/abusech';

const { request, keyState } = vi.hoisted(() => ({ request: vi.fn(), keyState: vi.fn() }));
vi.mock('@/services/integrations/http', () => ({ integrationRequest: request }));
vi.mock('@/services/storage', () => ({ getStoredApiKeyState: keyState }));

import { lookupAbusech } from './lookup';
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
});
