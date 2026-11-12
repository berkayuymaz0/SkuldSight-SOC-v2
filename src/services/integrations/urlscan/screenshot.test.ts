import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getStoredApiKeyState = vi.fn();

vi.mock('@/services/storage', () => ({
  getStoredApiKeyState: (...args: unknown[]) => getStoredApiKeyState(...args),
}));
vi.mock('@/services/rate-limiter', () => ({
  throttle: (_id: string, task: () => Promise<unknown>) => task(),
}));

import {
  fetchUrlscanScreenshot,
  resetUrlscanScreenshotCacheForTests,
} from './screenshot';

const UUID = '0196d976-07f6-7aae-8a57-aa019145f31c';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe('URLScan.io screenshot fetch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetUrlscanScreenshotCacheForTests();
    getStoredApiKeyState.mockResolvedValue({ key: 'secret', expired: false });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches and caches a verified PNG with header-only auth', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchUrlscanScreenshot(UUID);
    const second = await fetchUrlscanScreenshot(UUID);
    expect(first).toMatchObject({ ok: true, mimeType: 'image/png', size: PNG.length });
    expect(first.ok && first.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `https://urlscan.io/screenshots/${UUID}.png`,
      expect.objectContaining({ redirect: 'error', headers: expect.objectContaining({ 'API-Key': 'secret' }) }),
    );
  });

  it('rejects invalid UUIDs before storage or network access', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchUrlscanScreenshot('../bad')).resolves.toEqual({
      ok: false,
      errorKey: 'errorUrlscanScreenshotInvalid',
    });
    expect(getStoredApiKeyState).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires the existing URLScan API key', async () => {
    getStoredApiKeyState.mockResolvedValue({ key: '', expired: false });
    await expect(fetchUrlscanScreenshot(UUID)).resolves.toEqual({
      ok: false,
      errorKey: 'errorUrlscanNoKey',
    });
  });

  it('maps missing, oversized, and invalid image responses safely', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(
        new Response('', {
          status: 200,
          headers: { 'Content-Type': 'image/png', 'Content-Length': String(3 * 1024 * 1024) },
        }),
      )
      .mockResolvedValueOnce(
        new Response('not-an-image', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchUrlscanScreenshot(UUID)).resolves.toMatchObject({
      ok: false,
      errorKey: 'errorUrlscanScreenshotUnavailable',
    });
    await expect(fetchUrlscanScreenshot(UUID)).resolves.toMatchObject({
      ok: false,
      errorKey: 'errorUrlscanScreenshotTooLarge',
    });
    await expect(fetchUrlscanScreenshot(UUID)).resolves.toMatchObject({
      ok: false,
      errorKey: 'errorUrlscanScreenshotInvalid',
    });
  });
});
