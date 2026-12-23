import { beforeEach, describe, expect, it, vi } from 'vitest';

const { post, integrationRequest, getStoredApiKeyState, storageGet } = vi.hoisted(() => ({
  post: vi.fn(),
  integrationRequest: vi.fn(),
  getStoredApiKeyState: vi.fn(),
  storageGet: vi.fn(),
}));

vi.mock('@/services/http-client', () => ({ httpClient: { post } }));
vi.mock('@/services/integrations/http', () => ({
  integrationRequest: (...args: unknown[]) => integrationRequest(...args),
}));
vi.mock('@/services/rate-limiter', () => ({
  throttle: (_id: string, task: () => Promise<unknown>) => task(),
}));
vi.mock('@/services/storage', () => ({
  getStoredApiKeyState: (...args: unknown[]) => getStoredApiKeyState(...args),
  storageGet: (...args: unknown[]) => storageGet(...args),
}));

import {
  getUrlscanScanResult,
  normalizeUrlscanScanTarget,
  resetUrlscanSubmissionCacheForTests,
  submitUrlscanScan,
} from './submission';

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

function submissionResponse(status = 200, body: unknown = {
  uuid: UUID,
  url: 'https://example.com/',
  visibility: 'unlisted',
}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('URLScan.io scan submission', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await resetUrlscanSubmissionCacheForTests();
    getStoredApiKeyState.mockResolvedValue({ key: 'secret', expired: false });
    storageGet.mockResolvedValue({ vtApiKeyTtlDays: 30 });
  });

  it('normalizes domains and public HTTP(S) URLs', () => {
    expect(normalizeUrlscanScanTarget('Example.COM', 'domain')).toBe('https://example.com/');
    expect(normalizeUrlscanScanTarget('http://example.com/a?x=1', 'url')).toBe(
      'http://example.com/a?x=1',
    );
  });

  it('strips credentials and rejects private URLs and mismatched kinds', () => {
    expect(normalizeUrlscanScanTarget('https://user:pass@example.com/', 'url')).toBe(
      'https://example.com/',
    );
    expect(() => normalizeUrlscanScanTarget('http://127.0.0.1/', 'url')).toThrow();
    expect(() => normalizeUrlscanScanTarget('1.1.1.1', 'domain')).toThrow();
  });

  it('submits an unlisted scan once and reuses the recent UUID', async () => {
    post.mockResolvedValue(submissionResponse());

    const first = await submitUrlscanScan('example.com', 'domain');
    const second = await submitUrlscanScan('example.com', 'domain');

    expect(first).toMatchObject({
      ok: true,
      uuid: UUID,
      resultUrl: `https://urlscan.io/result/${UUID}/`,
      submittedUrl: 'https://example.com/',
      visibility: 'unlisted',
      reused: false,
    });
    expect(second).toMatchObject({ ok: true, uuid: UUID, reused: true });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      'https://urlscan.io/api/v1/scan',
      expect.objectContaining({
        headers: expect.objectContaining({ 'API-Key': 'secret' }),
        json: { url: 'https://example.com/', visibility: 'unlisted' },
      }),
    );
  });

  it('handles missing and expired API keys without a request', async () => {
    getStoredApiKeyState.mockResolvedValueOnce({ key: '', expired: false });
    await expect(submitUrlscanScan('example.com', 'domain')).resolves.toEqual({
      ok: false,
      errorKey: 'errorUrlscanNoKey',
    });

    getStoredApiKeyState.mockResolvedValueOnce({ key: '', expired: true });
    await expect(submitUrlscanScan('example.com', 'domain')).resolves.toMatchObject({
      ok: false,
      errorKey: 'errorUrlscanKeyExpired',
      errorVars: { days: 30 },
    });
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'errorUrlscanUnauthorized'],
    [403, 'errorUrlscanForbidden'],
    [429, 'errorUrlscanRateLimit'],
    [503, 'errorUrlscanUnavailable'],
  ])('maps submission HTTP %s to %s', async (status, errorKey) => {
    post.mockResolvedValue(submissionResponse(status, { message: 'failed' }));
    await expect(submitUrlscanScan('example.com', 'domain')).resolves.toEqual({
      ok: false,
      errorKey,
    });
  });

  it('distinguishes an invalid API key from an invalid IOC on HTTP 400', async () => {
    post.mockResolvedValue(submissionResponse(400, { message: 'Invalid API key format', status: 400 }));
    await expect(submitUrlscanScan('example.com', 'domain')).resolves.toEqual({ ok: false, errorKey: 'errorUrlscanInvalidKey' });
  });

  it.each([
    ['DNS Error - Could not resolve domain', 'errorUrlscanDns'],
    ['SSL certificate has expired', 'errorUrlscanTargetTls'],
    ['Connection timed out', 'errorUrlscanTargetTimeout'],
    ['Connection refused', 'errorUrlscanTargetConnection'],
  ])('explains the provider reason %s as %s', async (message, errorKey) => {
    post.mockResolvedValue(submissionResponse(400, { errors: [{ title: message }] }));
    await expect(submitUrlscanScan('example.com', 'domain')).resolves.toEqual({ ok: false, errorKey });
  });

  it('does not infer DNS errors from a server failure', async () => {
    post.mockResolvedValue(submissionResponse(503, { message: 'DNS Error - Could not resolve domain' }));
    await expect(submitUrlscanScan('example.com', 'domain')).resolves.toEqual({ ok: false, errorKey: 'errorUrlscanUnavailable' });
  });

  it('keeps the API rejection reason and redacts credentials before returning it', async () => {
    post.mockResolvedValue(submissionResponse(400, { message: 'Scan rejected: secret cannot be used' }));
    const result = await submitUrlscanScan('example.com', 'domain');
    expect(result).toEqual({ ok: false, errorKey: 'errorUrlscanRequestRejected', errorVars: { reason: 'Scan rejected: [REDACTED] cannot be used' } });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('distinguishes invalid API keys while polling', async () => {
    integrationRequest.mockResolvedValue(integrationResponse(400, { message: 'Invalid API key format' }));
    await expect(getUrlscanScanResult(UUID)).resolves.toEqual({ ok: false, errorKey: 'errorUrlscanInvalidKey' });
  });

  it('handles malformed and network responses safely', async () => {
    post.mockResolvedValueOnce(submissionResponse(200, { uuid: 'bad' }));
    await expect(submitUrlscanScan('example.com', 'domain')).resolves.toEqual({
      ok: false,
      errorKey: 'errorUrlscanMalformed',
    });

    post.mockRejectedValueOnce(new Error('offline'));
    await expect(submitUrlscanScan('example.net', 'domain')).resolves.toEqual({
      ok: false,
      errorKey: 'errorUrlscanUnavailable',
    });
  });

  it('handles storage failures without attempting a request', async () => {
    getStoredApiKeyState.mockRejectedValue(new Error('storage unavailable'));
    await expect(submitUrlscanScan('example.com', 'domain')).resolves.toEqual({
      ok: false,
      errorKey: 'errorUrlscanUnavailable',
    });
    expect(post).not.toHaveBeenCalled();
  });
});

describe('URLScan.io submitted scan polling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getStoredApiKeyState.mockResolvedValue({ key: 'secret', expired: false });
  });

  it('treats 404 as processing and 410 as expired', async () => {
    integrationRequest
      .mockResolvedValueOnce(integrationResponse(404, { message: 'processing' }))
      .mockResolvedValueOnce(integrationResponse(410, { message: 'deleted' }));

    await expect(getUrlscanScanResult(UUID)).resolves.toEqual({ ok: true, status: 'pending' });
    await expect(getUrlscanScanResult(UUID)).resolves.toEqual({
      ok: false,
      errorKey: 'errorUrlscanScanExpired',
    });
  });

  it('normalizes a completed Result API response', async () => {
    integrationRequest.mockResolvedValue(
      integrationResponse(200, {
        task: {
          uuid: UUID,
          time: '2026-11-11T10:00:00.000Z',
          url: 'https://example.com/',
          source: 'api',
          method: 'api',
        },
        page: {
          url: 'https://example.com/',
          domain: 'example.com',
          ip: '93.184.216.34',
          title: 'Example',
        },
        stats: { requests: 7 },
        verdicts: {
          urlscan: { malicious: true, score: 90, categories: ['phishing'] },
        },
      }),
    );

    await expect(getUrlscanScanResult(UUID)).resolves.toMatchObject({
      ok: true,
      status: 'complete',
      result: {
        found: true,
        classification: 'malicious',
        latest: { uuid: UUID, score: 90, requestCount: 7 },
      },
    });
  });

  it('does not report a submitted URL as legitimate when the scan ended on another site', async () => {
    integrationRequest.mockResolvedValue(
      integrationResponse(200, {
        task: { uuid: UUID, url: 'https://login-check.example/', time: '2026-11-11T10:00:00.000Z' },
        page: { url: 'https://www.google.com/', domain: 'www.google.com' },
        verdicts: { urlscan: { malicious: false, score: -60 } },
      }),
    );
    await expect(getUrlscanScanResult(UUID)).resolves.toMatchObject({
      ok: true,
      status: 'complete',
      result: { classification: 'unknown', latest: { domain: 'www.google.com' } },
    });
  });

  it('rejects invalid UUIDs before storage or network access', async () => {
    await expect(getUrlscanScanResult('../bad')).resolves.toEqual({
      ok: false,
      errorKey: 'errorUrlscanInvalidIoc',
    });
    expect(getStoredApiKeyState).not.toHaveBeenCalled();
    expect(integrationRequest).not.toHaveBeenCalled();
  });
});
