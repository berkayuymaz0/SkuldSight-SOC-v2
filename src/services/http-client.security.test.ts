import { afterEach, describe, expect, it, vi } from 'vitest';
import { integrationRequest } from './http-client';

vi.mock('./rate-limiter', () => ({ throttle: (_id: string, run: () => Promise<unknown>) => run() }));

afterEach(() => vi.unstubAllGlobals());

describe('authenticated provider boundary', () => {
  it('rejects an oversized upstream body through the real HTTP facade', async () => {
    const cancel = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({ cancel }), {
      headers: { 'Content-Length': String(9 * 1024 * 1024) },
    })));
    await expect(integrationRequest({ id: 'vt', url: 'https://www.virustotal.com/api/v3/test',
      authHeader: { name: 'x-apikey', value: 'test-secret' } })).rejects.toThrow('Provider request failed');
    expect(cancel).toHaveBeenCalled();
  });

  it.each([
    ['vt', 'https://www.virustotal.com/api/v3/test', 'x-apikey'],
    ['abuse', 'https://api.abuseipdb.com/api/v2/check', 'Key'],
    ['urlscan', 'https://urlscan.io/api/v1/search/', 'API-Key'],
    ['threatfox', 'https://threatfox-api.abuse.ch/api/v1/', 'Auth-Key'],
  ])('locks %s credentials to the initial request', async (id, url, name) => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await integrationRequest({ id, url, authHeader: { name, value: 'test-secret' } });
    const request = (fetchMock.mock.calls as unknown as [Request][])[0]![0];
    expect(request.redirect).toBe('error');
    expect(request.credentials).toBe('omit');
    expect(request.headers.get(name)).toBe('test-secret');
    expect(request.url).not.toContain('test-secret');
  });

  it.each([
    'https://www.virustotal.com.evil.example/test', 'http://www.virustotal.com/test',
    'https://user:pass@www.virustotal.com/test', 'https://urlscan.io/test',
  ])('rejects an incorrect VT credential destination: %s', async url => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(integrationRequest({ id: 'vt', url, authHeader: { name: 'x-apikey', value: 'test-secret' } }))
      .rejects.toThrow('Invalid authenticated provider endpoint');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['Error', 'TimeoutError', 'AbortError'])('removes credential-bearing %s objects', async name => {
    const original = Object.assign(new Error('test-secret in request'), { name,
      request: new Request('https://www.virustotal.com', { headers: { 'x-apikey': 'test-secret' } }) });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(original));
    const error = await integrationRequest({ id: 'vt', url: 'https://www.virustotal.com/api/v3/test',
      authHeader: { name: 'x-apikey', value: 'test-secret' } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBe(original);
    expect(String(error)).not.toContain('test-secret');
    expect(error).not.toHaveProperty('request');
    expect(error).not.toHaveProperty('cause');
    expect((error as Error).name).toBe(name);
  });

  it('redacts a credential echoed in an HTTP error body before parsing it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"invalid test-secret"}', { status: 401 })));
    const result = await integrationRequest({ id: 'vt', url: 'https://www.virustotal.com/api/v3/test',
      authHeader: { name: 'x-apikey', value: 'test-secret' } });
    expect(JSON.stringify(result)).not.toContain('test-secret');
    expect(result.data).toEqual({ error: 'invalid [REDACTED]' });
  });
});
