import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LookupContext } from '@/services/integrations/types';
import { otxPulseCountText, sanitizeOtxReportUrl } from '@/shared/integrations/otx';
import { mergeIntegrationLookups, peerData } from '@/services/scan/result';

const { request, keyState } = vi.hoisted(() => ({ request: vi.fn(), keyState: vi.fn() }));
vi.mock('@/services/integrations/http', () => ({ integrationRequest: request }));
vi.mock('@/services/storage', () => ({ getStoredApiKeyState: keyState }));

import { queryOtx } from './client';
import { lookupOtx } from './lookup';
import { emptyOtxResult, otxDate, parseOtxResponse } from './parse';
import { otxPlugin } from './plugin';

const ctx: LookupContext = { detected: { kind: 'domain', value: 'example.com' } };
const pulse = { id: '63d10e46581edfe9bba0da3f', name: 'Example research', description: 'Context only',
  author: { username: 'researcher' }, created: '2026-11-01T12:34:56.123456', modified: '2026-11-02T12:34:56Z',
  tags: ['phishing', 'phishing'], related_indicator_is_active: 0 };
const raw = { indicator: 'example.com', type: 'domain', validation: [{ source: 'whitelist', name: 'Whitelisted domain' }],
  pulse_info: { count: 1, pulses: [pulse] } };
function respond(data: unknown, status = 200) {
  request.mockResolvedValue({ ok: status === 200, status, data, text: JSON.stringify(data) });
}

describe('OTX provider', () => {
  beforeEach(() => {
    request.mockReset(); keyState.mockReset();
    keyState.mockResolvedValue({ key: 'secret-test-key', expired: false });
  });

  it('normalizes pulse context without producing a clean or malicious verdict', async () => {
    respond(raw);
    expect(await lookupOtx(ctx)).toMatchObject({ integrationId: 'otx', status: 'ok', data: {
      signals: { threatLevel: 'unknown' }, detail: { ok: true, found: true, pulseCount: 1,
        validation: ['Whitelisted domain'], pulses: [{ active: false, author: 'researcher', tags: ['phishing'],
          createdAt: '2026-11-01T12:34:56.123Z', modifiedAt: '2026-11-02T12:34:56.000Z',
          reportUrl: 'https://otx.alienvault.com/pulse/63d10e46581edfe9bba0da3f' }] },
    } });
    expect(request.mock.calls[0]![0]).toMatchObject({
      id: 'otx', url: 'https://otx.alienvault.com/api/v1/indicators/domain/example.com/general',
      authHeader: { name: 'X-OTX-API-KEY', value: 'secret-test-key' }, timeoutMs: 12_000, redirect: 'error',
    });
    expect(request.mock.calls[0]![0].url).not.toContain('secret-test-key');
  });

  it.each([
    ['ip', '8.8.8.8', 'IPv4', 'IPv4'], ['ip', '2606:4700:4700::1111', 'IPv6', 'IPv6'],
    ['domain', 'bbc.co.uk', 'domain', 'domain'], ['domain', 'www.bbc.co.uk', 'hostname', 'hostname'],
    ['domain', 'github.io', 'domain', 'domain'], ['domain', 'test.duckdns.org', 'hostname', 'hostname'],
    ['url', 'https://example.com/Path?q=Case', 'url', 'url'],
    ['file', 'a'.repeat(32), 'file', 'md5'], ['file', 'a'.repeat(40), 'file', 'sha1'], ['file', 'a'.repeat(64), 'file', 'sha256'],
  ] as const)('routes %s %s to the official general path', async (kind, indicator, slug, type) => {
    respond({ indicator, type, pulse_info: { count: 0, pulses: [] } });
    expect(await queryOtx(indicator, kind, 'key')).toMatchObject({ found: false });
    const url = request.mock.calls[0]![0].url;
    expect(url).toBe(`https://otx.alienvault.com/api/v1/indicators/${slug}/${encodeURIComponent(indicator)}/general`);
    expect(new URL(url).search).toBe('');
  });

  it.each([400, 401, 403, 429, 500, 503])('handles HTTP %s without failing a successful peer', async status => {
    respond({ detail: 'secret-test-key' }, status);
    const result = await lookupOtx(ctx);
    expect(result).toMatchObject({ status: 'error', errorKey: status === 400 ? 'errorOtxInvalidIoc'
      : status === 401 || status === 403 ? 'errorOtxUnauthorized'
      : status === 429 ? 'errorOtxRateLimit' : 'errorOtxUnavailable' });
    expect(JSON.stringify(result)).not.toContain('secret-test-key');
    const merged = mergeIntegrationLookups('example.com', 'domain', [result, {
      integrationId: 'vt', status: 'ok', data: peerData({ stats: { harmless: 1 } }, { threatLevel: 'clean' }),
    }]);
    expect(merged.ok).toBe(true);
    expect(merged.byIntegration.vt?.status).toBe('ok');
  });

  it('treats a 404 as no pulse data with neutral signals', async () => {
    respond({ detail: 'Not found' }, 404);
    expect(await lookupOtx(ctx)).toMatchObject({ status: 'ok', data: {
      signals: { threatLevel: 'unknown' }, detail: { found: false, pulseCount: 0, pulses: [] },
    } });
  });

  it('redacts network failures and distinguishes timeouts', async () => {
    request.mockRejectedValue(new Error('secret-test-key request failed'));
    const result = await lookupOtx(ctx);
    expect(result).toMatchObject({ status: 'error', errorKey: 'errorOtxUnavailable' });
    expect(JSON.stringify(result)).not.toContain('secret-test-key');
    request.mockRejectedValue(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    expect(await lookupOtx(ctx)).toMatchObject({ status: 'error', errorKey: 'errorPeerTimeout' });
  });

  it('forwards cancellation', async () => {
    const controller = new AbortController(); controller.abort();
    request.mockRejectedValue(controller.signal.reason);
    await expect(lookupOtx({ ...ctx, signal: controller.signal })).rejects.toBe(controller.signal.reason);
    expect(request.mock.calls[0]![0].signal).toBe(controller.signal);
  });

  it('rejects invalid, private and reserved indicators before network', async () => {
    for (const value of ['127.0.0.1', '192.168.1.1', '::1', '2001:db8::1']) {
      await expect(queryOtx(value, 'ip', 'key')).rejects.toThrow();
    }
    await expect(queryOtx('https://127.0.0.1/a', 'url', 'key')).rejects.toThrow();
    await expect(queryOtx('invalid', 'domain', 'key')).rejects.toMatchObject({ errorKey: 'errorOtxInvalidIoc' });
    await expect(queryOtx('example.com', 'ip', 'key')).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('skips unknown types and disables missing/expired keys', async () => {
    expect(await lookupOtx({ detected: { kind: 'unknown', value: '?' } })).toMatchObject({ status: 'skipped' });
    keyState.mockResolvedValue({ key: '', expired: false });
    expect(await lookupOtx(ctx)).toMatchObject({ status: 'disabled', errorKey: 'errorOtxNoKey' });
    keyState.mockResolvedValue({ key: 'old', expired: true });
    expect(await lookupOtx(ctx)).toMatchObject({ status: 'disabled', errorKey: 'errorOtxKeyExpired' });
    expect(request).not.toHaveBeenCalled();
  });

  it('tests authentication with the private subscribed endpoint rather than public lookup', async () => {
    respond({ results: [] });
    expect(await otxPlugin.testConnection!('draft-key')).toEqual({ ok: true });
    expect(request.mock.calls[0]![0]).toMatchObject({
      url: 'https://otx.alienvault.com/api/v1/pulses/subscribed?limit=1', authHeader: { value: 'draft-key' },
    });
    respond({}, 403);
    expect(await otxPlugin.testConnection!('key')).toMatchObject({ ok: false, error: 'unauthorized' });
    respond({}, 404);
    expect(await otxPlugin.testConnection!('key')).toMatchObject({ ok: false });
    respond({});
    expect(await otxPlugin.testConnection!('key')).toMatchObject({ ok: false, detail: 'errorOtxMalformed' });
    keyState.mockResolvedValue({ key: '', expired: true });
    expect(await otxPlugin.testConnection!()).toMatchObject({ ok: false, error: 'no_api_key' });
  });
});

describe('OTX response parsing', () => {
  it.each([null, '', {}, { indicator: 'example.com', type: 'domain' },
    { ...raw, pulse_info: { count: -1, pulses: [] } }, { ...raw, indicator: 'other.com' },
    { ...raw, type: 'url' }])('rejects malformed/mismatched responses %#', value => {
    expect(() => parseOtxResponse(value, 'example.com', 'domain')).toThrow();
  });
  it('deduplicates and bounds pulse details, preserving inactive and unknown association state', () => {
    const result = parseOtxResponse({ ...raw, pulse_info: { count: 50, pulses: [null, {}, pulse, pulse,
      ...Array.from({ length: 20 }, (_, i) => ({ ...pulse, id: i.toString(16).padStart(24, '0'),
        name: 'x'.repeat(500), description: 'y'.repeat(5000), related_indicator_is_active: null }))] } }, 'example.com', 'domain');
    expect(result.pulses).toHaveLength(10);
    expect(result.pulseCount).toBe(50);
    expect(result.pulses[1]).toMatchObject({ active: null });
    expect(result.pulses[1]!.name.length).toBe(200);
    expect(result.pulses[1]!.description.length).toBe(600);
  });
  it('accepts empty results and preserves count if optional pulse entries are malformed', () => {
    expect(parseOtxResponse({ ...raw, pulse_info: { count: 0, pulses: [] } }, 'example.com', 'domain').found).toBe(false);
    expect(parseOtxResponse({ ...raw, pulse_info: { count: 1, pulses: [null] } }, 'example.com', 'domain'))
      .toMatchObject({ found: true, pulseCount: 1, pulses: [] });
  });
  it('normalizes dates and rejects invalid dates', () => {
    expect(otxDate('2026-11-01T12:00:00+03:00')).toBe('2026-11-01T09:00:00.000Z');
    for (const value of [undefined, null, 'bad', '2026-13-99T00:00:00', '2026-02-30T00:00:00', '2026-01-01T24:00:00', '01/02/2026']) expect(otxDate(value)).toBe('');
  });
  it.each([
    ['2606:4700:4700::1111', '2606:4700:4700:0:0:0:0:1111', 'IPv6'],
    ['http://example.com/a b', 'http://example.com/a%20b', 'url'],
  ])('accepts the spelling OTX returns for %s', (requested, returned, type) => {
    expect(parseOtxResponse({ ...raw, indicator: returned, type }, requested, type))
      .toMatchObject({ found: true, indicator: requested });
  });
  it('still rejects a different IPv6 address', () => {
    expect(() => parseOtxResponse({ ...raw, indicator: '2606:4700:4700:0:0:0:0:1001', type: 'IPv6' },
      '2606:4700:4700::1111', 'IPv6')).toThrow();
  });
  it('links hostname reports and marks a capped pulse count', () => {
    expect(emptyOtxResult('www.bbc.co.uk', 'hostname').reportUrl)
      .toBe('https://otx.alienvault.com/indicator/hostname/www.bbc.co.uk');
    expect([0, 7, 50].map(pulseCount => otxPulseCountText({ pulseCount }))).toEqual(['0', '7', '50+']);
  });
  it('keeps URL path case distinct', () => {
    expect(() => parseOtxResponse({ ...raw, type: 'url', indicator: 'https://example.com/Path' },
      'https://example.com/path', 'url')).toThrow();
  });
  it.each(['javascript:alert(1)', 'https://evil.com/pulse/63d10e46581edfe9bba0da3f',
    'https://otx.alienvault.com.evil.com/indicator/domain/example.com', 'https://user@otx.alienvault.com/indicator/domain/example.com',
    'https://otx.alienvault.com/api/v1/indicators/submit_url', 'https://otx.alienvault.com/indicator/domain/example.com?q=secret'])('rejects unsafe links: %s', value => {
    expect(sanitizeOtxReportUrl(value)).toBe('');
  });
});
