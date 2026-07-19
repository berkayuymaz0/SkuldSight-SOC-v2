// USOM address API yardımcıları birim testleri.

import { describe, expect, it, vi } from 'vitest';

import {
  lookupUsomForIoc,
  normalizeUsomAddress,
  usomAddressMatchesIoc,
} from './lookup';
import { integrationRequest } from '@/services/integrations/http';

vi.mock('@/services/feeds/cache', () => ({
  NEWS_FETCH_TIMEOUT_MS: 5000,
}));

vi.mock('@/services/integrations/http', () => ({
  integrationRequest: vi.fn(),
}));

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
});
