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

// Real USOM rows are scheme-less (`host/path/?query`), as returned by /api/address/index.
describe('USOM real-format records', () => {
  const rec = (url: string, type: string) => ({ id: 7, url, type, desc: 'PH', source: 'IH', date: '2024-12-13 07:31:42', criticality_level: 4, connectiontype: 'PH' });
  const ok = (models: unknown[]) => ({ ok: true, status: 200, text: JSON.stringify({ models, totalCount: models.length }), data: null,
    response: { status: 200, ok: true, headers: new Headers() } });
  const sentQuery = (call: number) => new URL((vi.mocked(integrationRequest).mock.calls[call]![0] as { url: string }).url).searchParams;

  it('queries scheme-less URLs and matches scheme-less records', async () => {
    vi.mocked(integrationRequest).mockReset().mockResolvedValueOnce(ok([rec('bu-haftaninsonkampanyasi.shop/sadece-online-ozel/', 'url')]));
    const result = await lookupUsomForIoc('https://bu-haftaninsonkampanyasi.shop/sadece-online-ozel/', 'url');
    expect(result).toMatchObject({ ok: true, listed: true, match: { id: 7 } });
    expect(sentQuery(0).get('q')).toBe('bu-haftaninsonkampanyasi.shop/sadece-online-ozel');
    expect(sentQuery(0).get('type')).toBe('url');
    expect(integrationRequest).toHaveBeenCalledTimes(1);
  });

  it('matches a redacted scanned URL against a listed URL with tracking query', () => {
    expect(usomAddressMatchesIoc(rec('para-evreni.online/fz8cmD?utm_campaign=x', 'url'), 'https://para-evreni.online/fz8cmD', 'url')).toBe(true);
    expect(usomAddressMatchesIoc(rec('evil.shop/login', 'url'), 'https://www.evil.shop/login?next=1', 'url')).toBe(true);
    expect(usomAddressMatchesIoc(rec('evil.shop/login2', 'url'), 'https://evil.shop/login', 'url')).toBe(false);
  });

  it('falls back to the URL host as a listed domain only when no URL record matches', async () => {
    vi.mocked(integrationRequest).mockReset()
      .mockResolvedValueOnce(ok([]))
      .mockResolvedValueOnce(ok([rec('uwmedupl.webflow.io', 'domain')]));
    const result = await lookupUsomForIoc('https://uwmedupl.webflow.io/login', 'url');
    expect(result).toMatchObject({ ok: true, listed: true, match: { type: 'domain', url: 'uwmedupl.webflow.io' } });
    expect(sentQuery(1).get('type')).toBe('domain');
    expect(sentQuery(1).get('q')).toBe('uwmedupl.webflow.io');
  });

  it('keeps a URL unlisted when the host fallback finds only sibling subdomains', async () => {
    vi.mocked(integrationRequest).mockReset()
      .mockResolvedValueOnce(ok([]))
      .mockResolvedValueOnce(ok([rec('other.webflow.io', 'domain')]));
    expect(await lookupUsomForIoc('https://mine.webflow.io/', 'url')).toMatchObject({ ok: true, listed: false });
  });

  it('does not flag shared-hosting parents of listed subdomains (PSL private suffixes)', () => {
    expect(usomAddressMatchesIoc(rec('phish.blogspot.com', 'domain'), 'blogspot.com', 'domain')).toBe(false);
    expect(usomAddressMatchesIoc(rec('uwmedupl.webflow.io', 'domain'), 'webflow.io', 'domain')).toBe(false);
    expect(usomAddressMatchesIoc(rec('verifyaccount-google.com', 'domain'), 'google.com', 'domain')).toBe(false);
  });

  it('flags the attacker-owned parent site and subdomains of listed domains', () => {
    expect(usomAddressMatchesIoc(rec('login.evil-bank.com', 'domain'), 'evil-bank.com', 'domain')).toBe(true);
    expect(usomAddressMatchesIoc(rec('a.b.evil-bank.com', 'domain'), 'b.evil-bank.com', 'domain')).toBe(true);
    expect(usomAddressMatchesIoc(rec('evil.com', 'domain'), 'a.evil.com', 'domain')).toBe(true);
    expect(usomAddressMatchesIoc(rec('www.evil.com', 'domain'), 'evil.com', 'domain')).toBe(true);
  });

  it('searches domains without www so both stored forms are found', async () => {
    vi.mocked(integrationRequest).mockReset().mockResolvedValueOnce(ok([rec('evil.com', 'domain')]));
    expect(await lookupUsomForIoc('www.evil.com', 'domain')).toMatchObject({ listed: true });
    expect(sentQuery(0).get('q')).toBe('evil.com');
  });

  it('uses the ip6 type and canonical IPv6 comparison', async () => {
    vi.mocked(integrationRequest).mockReset().mockResolvedValueOnce(ok([rec('2001:4860:0:0:0:0:0:8888', 'ip6')]));
    expect(await lookupUsomForIoc('2001:4860::8888', 'ip')).toMatchObject({ listed: true });
    expect(sentQuery(0).get('type')).toBe('ip6');
  });

  it('turns a non-numeric criticality into null instead of NaN', () => {
    expect(normalizeUsomAddress({ url: 'evil.com', criticality_level: 'high' })?.criticality_level).toBeNull();
    expect(normalizeUsomAddress({ url: 'evil.com', criticality_level: '7' })?.criticality_level).toBe(7);
  });
});

describe('URL host search', () => {
  const answer = (ok: boolean, status: number, text: string) =>
    ({ ok, status, text, data: null, response: { status, ok, headers: new Headers() } });

  it('reports the failure instead of "not listed" when only the host search fails', async () => {
    vi.mocked(integrationRequest)
      .mockResolvedValueOnce(answer(true, 200, JSON.stringify({ models: [] })))
      .mockResolvedValueOnce(answer(false, 429, ''));
    expect(await lookupUsomForIoc('https://evil.example/a', 'url')).toMatchObject({
      ok: false, listed: false, errorKey: 'errorUsomRateLimit',
    });
  });
});
