// USOM address API yardımcıları birim testleri.

import { describe, expect, it, vi } from 'vitest';

import {
  lookupUsomForIoc,
  normalizeUsomAddress,
  usomAddressMatchesIoc,
  classifyUsomHttpError,
} from './lookup';
import { integrationRequest } from '@/services/http-client';
import { lookupUsom } from './lookup-peer';

vi.mock('@/shared/scan/timeouts', () => ({
  PEER_LOOKUP_TIMEOUT_MS: 45_000,
}));

vi.mock('@/services/http-client', () => ({
  integrationRequest: vi.fn(),
}));

describe('classifyUsomHttpError', () => {
  it.each([1, 3, 4, 6, 7, 8, 10, null])('does not classify a listed IOC as clean at criticality %s', async criticality => {
    const models = [{ id: 1, url: 'example.com', type: 'domain', criticality_level: criticality }];
    vi.mocked(integrationRequest).mockResolvedValue({ ok: true, status: 200,
      text: JSON.stringify({ models }), data: { models },
      response: { status: 200, ok: true, headers: new Headers() } });
    expect(await lookupUsom({ detected: { kind: 'domain', value: 'example.com' } })).toMatchObject({
      status: 'ok', data: { signals: { listed: true, threatLevel: 'malicious' } },
    });
  });
  it('keeps a valid unlisted IOC neutral instead of claiming safety', async () => {
    vi.mocked(integrationRequest).mockResolvedValue({ ok: true, status: 200,
      text: JSON.stringify({ models: [] }), data: { models: [] },
      response: { status: 200, ok: true, headers: new Headers() } });
    expect(await lookupUsom({ detected: { kind: 'domain', value: 'example.com' } })).toMatchObject({
      status: 'ok', data: { signals: { listed: false, threatLevel: 'unknown' } },
    });
  });
  it('maps auth and rate-limit statuses', () => {
    expect(classifyUsomHttpError(401)).toBe('errorUsomUnauthorized');
    expect(classifyUsomHttpError(403)).toBe('errorUsomUnauthorized');
    expect(classifyUsomHttpError(429)).toBe('errorUsomRateLimit');
    expect(classifyUsomHttpError(500)).toBe('errorUsomGeneric');
  });
});

describe('normalizeUsomAddress', () => {
  it('returns null when url is missing', () => {
    expect(normalizeUsomAddress({ id: 1 })).toBeNull();
  });

  it('normalizes address rows', () => {
    expect(
      normalizeUsomAddress({
        id: 7,
        url: 'https://evil.example',
        type: 'domain',
        source: 'US',
        date: '2026-01-01',
        criticality_level: 2,
      }),
    ).toEqual({
      id: 7,
      url: 'https://evil.example',
      type: 'domain',
      desc: '',
      source: 'US',
      date: '2026-01-01',
      criticality_level: 2,
      connectiontype: '',
    });
  });
});

describe('lookupUsomForIoc IP matching', () => {
  it('uses exact IP match and avoids partial substring hits', async () => {
    vi.mocked(integrationRequest).mockResolvedValue({
      ok: true,
      status: 200,
      text: JSON.stringify({
        models: [
          {
            id: 1,
            url: '11.1.1.10',
            type: 'ip',
            desc: '',
            source: '',
            date: '',
            criticality_level: 2,
            connectiontype: '',
          },
          {
            id: 2,
            url: '1.1.1.1',
            type: 'ip',
            desc: '',
            source: '',
            date: '',
            criticality_level: 2,
            connectiontype: '',
          },
        ],
        totalCount: 2,
        page: 1,
        pageCount: 1,
      }),
      data: null,
      response: { status: 200, ok: true, headers: new Headers() },
    });

    const result = await lookupUsomForIoc('1.1.1.1', 'ip');

    expect(result.listed).toBe(true);
    expect(result.match?.id).toBe(2);
  });

  it('rejects private IPs before network access', async () => {
    vi.mocked(integrationRequest).mockClear();
    const result = await lookupUsomForIoc('10.0.0.1', 'ip');
    expect(result).toMatchObject({
      ok: false,
      applicable: true,
      listed: false,
      errorKey: 'errorPrivateIp',
    });
    expect(integrationRequest).not.toHaveBeenCalled();
  });
});

describe('usomAddressMatchesIoc URL matching', () => {
  const base = {
    id: 1,
    type: 'url',
    desc: '',
    source: '',
    date: '',
    criticality_level: 2,
    connectiontype: '',
  };

  it('matches exact URL and path-prefix children', () => {
    expect(
      usomAddressMatchesIoc(
        { ...base, url: 'https://evil.example/phish' },
        'https://evil.example/phish',
        'url',
      ),
    ).toBe(true);
    expect(
      usomAddressMatchesIoc(
        { ...base, url: 'https://evil.example/phish/login' },
        'https://evil.example/phish',
        'url',
      ),
    ).toBe(true);
  });

  it('rejects substring false-positives in host or path', () => {
    expect(
      usomAddressMatchesIoc(
        { ...base, url: 'https://notevil.example/path' },
        'https://evil.example/path',
        'url',
      ),
    ).toBe(false);
    expect(
      usomAddressMatchesIoc(
        { ...base, url: 'https://evil.example/phishing' },
        'https://evil.example/phish',
        'url',
      ),
    ).toBe(false);
  });

  it('keeps scheme/host case-insensitive while preserving URL path and query case', () => {
    expect(usomAddressMatchesIoc({ ...base, url: 'HTTPS://EVIL.EXAMPLE/Payload?Token=A' },
      'https://evil.example/Payload?Token=A', 'url')).toBe(true);
    expect(usomAddressMatchesIoc({ ...base, url: 'https://evil.example/Payload' },
      'https://evil.example/payload', 'url')).toBe(false);
    expect(usomAddressMatchesIoc({ ...base, url: 'https://evil.example/payload?Token=A' },
      'https://evil.example/payload?token=a', 'url')).toBe(false);
  });
});

describe('USOM successful envelope validation', () => {
  it.each([{}, null, [], { models: null }, { models: {} }, { models: [null, {}] }])(
    'distinguishes malformed HTTP 200 from an empty blocklist result %#', async payload => {
      vi.mocked(integrationRequest).mockResolvedValue({ ok: true, status: 200, text: JSON.stringify(payload), data: null,
        response: { status: 200, ok: true, headers: new Headers() } });
      expect(await lookupUsomForIoc('example.com', 'domain')).toMatchObject({ ok: false, errorKey: 'errorUsomGeneric' });
    },
  );
  it('keeps a valid empty models array as no match', async () => {
    vi.mocked(integrationRequest).mockResolvedValue({ ok: true, status: 200, text: JSON.stringify({ models: [], totalCount: 0 }), data: null,
      response: { status: 200, ok: true, headers: new Headers() } });
    expect(await lookupUsomForIoc('example.com', 'domain')).toMatchObject({ ok: true, listed: false });
  });
});
