import { beforeEach, describe, expect, it, vi } from 'vitest';

import { integrationRequest } from '@/services/integrations/http';

vi.mock('@/services/integrations/http', () => ({ integrationRequest: vi.fn() }));

import {
  buildUrlscanQuery,
  classifyUrlscanHttpError,
  searchUrlscan,
  testUrlscanConnection,
} from './urlscan';

const UUID = '0196d976-07f6-7aae-8a57-aa019145f31c';

function integrationResponse(status: number, data: unknown, text?: string) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: text ?? JSON.stringify(data),
    data,
    response: { status, ok: status >= 200 && status < 300, headers: new Headers() },
  };
}

function mockResponse(status: number, data: unknown, text?: string): void {
  vi.mocked(integrationRequest).mockResolvedValue(integrationResponse(status, data, text));
}

function searchPayload(verdicts: Record<string, unknown>): Record<string, unknown> {
  return {
    total: 1,
    results: [
      {
        _id: UUID,
        task: {
          uuid: UUID,
          time: '2026-11-01T10:00:00.000Z',
          url: 'https://example.com/login',
          source: 'openphish',
          method: 'automatic',
          tags: ['phishing'],
        },
        page: {
          url: 'https://example.com/login',
          domain: 'example.com',
          ip: '93.184.216.34',
          title: 'Example Login',
          country: 'US',
          server: 'nginx',
          redirected: 'off-domain',
          status: '200',
          domainAgeDays: 12,
          asn: 'AS64500',
          asnname: 'Example Hosting',
          ptr: 'host.example.net',
          tlsIssuer: 'Example CA',
          tlsValidDays: 90,
          tlsAgeDays: 5,
          tlsValidFrom: '2026-10-27T10:00:00.000Z',
        },
        stats: { requests: 42, uniqIPs: 8, uniqCountries: 3, dataLength: 4096 },
        verdicts,
      },
    ],
  };
}

describe('URLScan.io Search API', () => {
  beforeEach(() => vi.clearAllMocks());

  it('normalizes a malicious historical scan', async () => {
    mockResponse(200, searchPayload({ malicious: true, score: 80, categories: ['phishing'] }));
    const result = await searchUrlscan('example.com', 'domain', 'secret');
    expect(result).toMatchObject({
      ok: true,
      found: true,
      total: 1,
      classification: 'malicious',
      latest: {
        uuid: UUID,
        score: 80,
        malicious: true,
        source: 'openphish',
        method: 'automatic',
        tags: ['phishing'],
        redirected: 'off-domain',
        httpStatus: '200',
        domainAgeDays: 12,
        asn: 'AS64500',
        asnName: 'Example Hosting',
        requestCount: 42,
        uniqueIpCount: 8,
        uniqueCountryCount: 3,
        dataLength: 4096,
        tlsIssuer: 'Example CA',
        resultUrl: `https://urlscan.io/result/${UUID}/`,
      },
    });
    expect(integrationRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'urlscan',
        authHeader: { name: 'API-Key', value: 'secret' },
      }),
    );
  });

  it('keeps an explicit negative verdict score legitimate', async () => {
    mockResponse(
      200,
      searchPayload({
        malicious: true,
        score: 80,
        urlscan: { malicious: false, score: -50 },
      }),
    );
    const result = await searchUrlscan('example.com', 'domain', 'secret');
    expect(result.classification).toBe('legitimate');
  });

  it('keeps verdict-less results unknown', async () => {
    mockResponse(200, searchPayload({ malicious: false, score: 0 }));
    const result = await searchUrlscan('https://example.com/login', 'url', 'secret');
    expect(result.classification).toBe('unknown');
  });

  it('enriches a Search API hit with the Result API verdict', async () => {
    vi.mocked(integrationRequest)
      .mockResolvedValueOnce(integrationResponse(200, searchPayload({})))
      .mockResolvedValueOnce(
        integrationResponse(200, {
          verdicts: {
            urlscan: {
              malicious: true,
              score: 100,
              categories: ['phishing'],
              brands: [{ key: 'microsoft', name: 'Microsoft' }],
            },
          },
        }),
      );

    const result = await searchUrlscan('example.com', 'domain', 'secret');
    expect(result).toMatchObject({
      classification: 'malicious',
      latest: {
        malicious: true,
        score: 100,
        categories: ['phishing'],
        brands: ['Microsoft'],
      },
    });
    expect(integrationRequest).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        url: `https://urlscan.io/api/v1/result/${UUID}/`,
        authHeader: { name: 'API-Key', value: 'secret' },
      }),
    );
  });

  it.each([
    ['rate limit', () => Promise.resolve(integrationResponse(429, { message: 'quota exceeded' }))],
    ['server error', () => Promise.resolve(integrationResponse(503, {}))],
    ['network failure', () => Promise.reject(new Error('Provider request failed'))],
  ])('keeps the Search API hit unclassified when the Result API verdict fails (%s)', async (_label, second) => {
    vi.mocked(integrationRequest)
      .mockResolvedValueOnce(integrationResponse(200, searchPayload({})))
      .mockImplementationOnce(second);

    const result = await searchUrlscan('example.com', 'domain', 'secret');
    expect(result).toMatchObject({
      found: true,
      classification: 'unknown',
      verdictUnavailable: true,
      latest: { uuid: UUID, title: 'Example Login' },
    });
  });

  it('still propagates an abort during the Result API verdict request', async () => {
    const controller = new AbortController();
    vi.mocked(integrationRequest)
      .mockResolvedValueOnce(integrationResponse(200, searchPayload({})))
      .mockImplementationOnce(async () => {
        controller.abort();
        const error = new Error('Provider request aborted');
        error.name = 'AbortError';
        throw error;
      });
    await expect(
      searchUrlscan('example.com', 'domain', 'secret', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('skips the Result API when the Search API hit already has the engine verdict', async () => {
    mockResponse(200, searchPayload({ urlscan: { malicious: false, score: 0 } }));
    const result = await searchUrlscan('example.com', 'domain', 'secret');
    expect(result.classification).toBe('unknown');
    expect(result.verdictUnavailable).toBeUndefined();
    expect(integrationRequest).toHaveBeenCalledTimes(1);
  });

  it('connection test sends only the Search API request', async () => {
    // A verdict-less hit would otherwise trigger the Result API.
    mockResponse(200, searchPayload({}));
    await expect(testUrlscanConnection('secret')).resolves.toEqual({ ok: true });
    expect(integrationRequest).toHaveBeenCalledTimes(1);
    expect(integrationRequest).toHaveBeenCalledWith(expect.objectContaining({ useThrottle: false }));
  });

  function redirectedPayload(pageUrl: string, pageDomain: string, urlscanVerdict: Record<string, unknown>) {
    const payload = searchPayload({ urlscan: urlscanVerdict });
    const row = (payload.results as Array<Record<string, Record<string, unknown>>>)[0]!;
    row.page = { ...row.page, url: pageUrl, domain: pageDomain };
    return payload;
  }

  it('does not let a redirect to another site vouch for the queried target', async () => {
    mockResponse(200, redirectedPayload('https://www.google.com/', 'www.google.com', { malicious: false, score: -50 }));
    await expect(searchUrlscan('example.com', 'domain', 'secret')).resolves.toMatchObject({
      found: true,
      classification: 'unknown',
      latest: { domain: 'www.google.com' },
    });
    await expect(
      searchUrlscan('https://example.com/login', 'url', 'secret'),
    ).resolves.toMatchObject({ classification: 'unknown' });
  });

  it('keeps legitimate verdicts on the same site and malicious verdicts after redirects', async () => {
    mockResponse(200, redirectedPayload('https://www.example.com/home', 'www.example.com', { malicious: false, score: -50 }));
    await expect(searchUrlscan('example.com', 'domain', 'secret')).resolves.toMatchObject({
      classification: 'legitimate',
    });
    mockResponse(200, redirectedPayload('https://phish.example.net/', 'phish.example.net', { malicious: true, score: 100 }));
    await expect(searchUrlscan('example.com', 'domain', 'secret')).resolves.toMatchObject({
      classification: 'malicious',
    });
  });

  it('treats different private-suffix sites as different targets', async () => {
    mockResponse(200, redirectedPayload('https://other.blogspot.com/', 'other.blogspot.com', { malicious: false, score: -10 }));
    await expect(searchUrlscan('evil.blogspot.com', 'domain', 'secret')).resolves.toMatchObject({
      classification: 'unknown',
    });
  });

  it('scopes IP verdicts to the queried address', async () => {
    mockResponse(200, searchPayload({ urlscan: { malicious: false, score: -50 } }));
    await expect(searchUrlscan('93.184.216.34', 'ip', 'secret')).resolves.toMatchObject({
      classification: 'legitimate',
    });
    await expect(searchUrlscan('8.8.8.8', 'ip', 'secret')).resolves.toMatchObject({
      classification: 'unknown',
    });
  });

  it('treats empty and 404 responses as no data', async () => {
    mockResponse(200, { total: 0, results: [] });
    await expect(searchUrlscan('example.com', 'domain', 'secret')).resolves.toMatchObject({
      found: false,
      total: 0,
    });
    mockResponse(404, { message: 'Not found' });
    await expect(searchUrlscan('example.com', 'domain', 'secret')).resolves.toMatchObject({
      found: false,
      total: 0,
    });
  });

  it.each([
    [400, 'errorUrlscanRequestRejected'],
    [401, 'errorUrlscanUnauthorized'],
    [403, 'errorUrlscanForbidden'],
    [429, 'errorUrlscanRateLimit'],
    [503, 'errorUrlscanUnavailable'],
  ])('maps HTTP %s to %s', async (status, errorKey) => {
    mockResponse(status, { message: 'request failed' });
    await expect(searchUrlscan('example.com', 'domain', 'secret')).rejects.toMatchObject({
      status,
      errorKey,
    });
    expect(classifyUrlscanHttpError(status)).toBe(errorKey);
  });

  it('rejects malformed responses safely', async () => {
    mockResponse(200, { results: 'not-an-array' });
    await expect(searchUrlscan('example.com', 'domain', 'secret')).rejects.toMatchObject({
      errorKey: 'errorUrlscanMalformed',
    });
  });

  it('rejects private IPs before network access', async () => {
    await expect(searchUrlscan('127.0.0.1', 'ip', 'secret')).rejects.toMatchObject({
      errorKey: 'errorPrivateIp',
    });
    expect(integrationRequest).not.toHaveBeenCalled();
  });

  it('maps network failures to provider-unavailable without exposing the API key', async () => {
    vi.mocked(integrationRequest).mockRejectedValue(new Error('network unavailable'));
    const promise = searchUrlscan('example.com', 'domain', 'super-secret');
    await expect(promise).rejects.toMatchObject({ errorKey: 'errorUrlscanUnavailable' });
    await expect(promise).rejects.not.toThrow(/super-secret/);
  });

  it('maps search TimeoutError to errorPeerTimeout', async () => {
    const timeout = new Error('URLScan.io request timed out');
    timeout.name = 'TimeoutError';
    vi.mocked(integrationRequest).mockRejectedValue(timeout);
    await expect(searchUrlscan('example.com', 'domain', 'secret')).rejects.toMatchObject({
      errorKey: 'errorPeerTimeout',
    });
  });

  it('escapes query-string syntax in URL indicators', () => {
    const query = buildUrlscanQuery('https://example.com/a?x=1&y=2', 'url');
    expect(query).toContain('page.url.keyword');
    expect(query).toContain('task.url.keyword');
    expect(query).toContain('https\\:\\/\\/example.com\\/a\\?x\\=1\\&y\\=2');
    expect(query).toContain('date:>now-1y');
  });

  it('targets primary scan fields for IP and domain indicators', () => {
    expect(buildUrlscanQuery('1.1.1.1', 'ip')).toContain('page.ip:"1.1.1.1"');
    expect(buildUrlscanQuery('example.com', 'domain')).toContain(
      '(page.domain:"example.com" OR task.domain:"example.com")',
    );
  });
});
