import { fetchWithRetry, getRetryConfigForIntegration } from '@/services/http-client';
import { throttle } from '@/services/rate-limiter';
import { getStoredApiKeyState } from '@/services/storage';

const SCREENSHOT_TIMEOUT_MS = 12_000;
const SCREENSHOT_MAX_BYTES = 2 * 1024 * 1024;
const SCREENSHOT_CACHE_TTL_MS = 5 * 60_000;
const SCREENSHOT_CACHE_MAX = 3;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type UrlscanScreenshotResult =
  | { ok: true; dataUrl: string; mimeType: 'image/png' | 'image/jpeg'; size: number }
  | { ok: false; errorKey: string };

type ScreenshotSuccess = Extract<UrlscanScreenshotResult, { ok: true }>;
type CacheRow = { expiresAt: number; value: ScreenshotSuccess };

const screenshotCache = new Map<string, CacheRow>();

function getCached(uuid: string): ScreenshotSuccess | null {
  const row = screenshotCache.get(uuid);
  if (!row) return null;
  if (row.expiresAt <= Date.now()) {
    screenshotCache.delete(uuid);
    return null;
  }
  screenshotCache.delete(uuid);
  screenshotCache.set(uuid, row);
  return row.value;
}

function setCached(uuid: string, value: ScreenshotSuccess): void {
  screenshotCache.set(uuid, {
    expiresAt: Date.now() + SCREENSHOT_CACHE_TTL_MS,
    value,
  });
  while (screenshotCache.size > SCREENSHOT_CACHE_MAX) {
    const oldest = screenshotCache.keys().next().value as string | undefined;
    if (!oldest) break;
    screenshotCache.delete(oldest);
  }
}

async function readBoundedBody(response: Response): Promise<Uint8Array | null> {
  const contentLength = Number(response.headers.get('Content-Length'));
  if (Number.isFinite(contentLength) && contentLength > SCREENSHOT_MAX_BYTES) return null;
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength <= SCREENSHOT_MAX_BYTES ? bytes : null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > SCREENSHOT_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function verifiedMime(bytes: Uint8Array, contentType: string): 'image/png' | 'image/jpeg' | null {
  const png =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  if (contentType === 'image/png' && png) return 'image/png';
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if ((contentType === 'image/jpeg' || contentType === 'image/jpg') && jpeg) {
    return 'image/jpeg';
  }
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function fetchUrlscanScreenshot(uuidInput: string): Promise<UrlscanScreenshotResult> {
  const uuid = String(uuidInput || '').trim().toLowerCase();
  if (!UUID_RE.test(uuid)) return { ok: false, errorKey: 'errorUrlscanScreenshotInvalid' };

  const keyState = await getStoredApiKeyState('urlscan');
  if (keyState.expired) return { ok: false, errorKey: 'errorUrlscanKeyExpired' };
  if (!keyState.key) return { ok: false, errorKey: 'errorUrlscanNoKey' };

  const cached = getCached(uuid);
  if (cached) return cached;

  return throttle('urlscan', async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SCREENSHOT_TIMEOUT_MS);
    try {
      const { response } = await fetchWithRetry(
        async () => {
          const response = await fetch(`https://urlscan.io/screenshots/${uuid}.png`, {
            method: 'GET',
            headers: { Accept: 'image/png,image/jpeg', 'API-Key': keyState.key },
            credentials: 'omit',
            redirect: 'error',
            referrerPolicy: 'no-referrer',
            signal: controller.signal,
          });
          return { response, text: '' };
        },
        getRetryConfigForIntegration('urlscan'),
        controller.signal,
      );

      if (response.status === 404 || response.status === 410) {
        return { ok: false, errorKey: 'errorUrlscanScreenshotUnavailable' };
      }
      if (response.status === 407) {
        return { ok: false, errorKey: 'errorNetworkProxyAuth' };
      }
      if (response.status === 403 && /^text\/html\b/i.test(response.headers.get('Content-Type') ?? '')) {
        return { ok: false, errorKey: 'errorNetworkPage' };
      }
      if (response.status === 401 || response.status === 403) {
        return { ok: false, errorKey: 'errorUrlscanUnauthorized' };
      }
      if (response.status === 429) {
        return { ok: false, errorKey: 'errorUrlscanRateLimit' };
      }
      if (!response.ok) {
        return { ok: false, errorKey: 'errorUrlscanUnavailable' };
      }

      const bytes = await readBoundedBody(response);
      if (!bytes) return { ok: false, errorKey: 'errorUrlscanScreenshotTooLarge' };
      const contentType = (String(response.headers.get('Content-Type') || '').split(';')[0] ?? '')
        .trim()
        .toLowerCase();
      const mimeType = verifiedMime(bytes, contentType);
      if (!mimeType) return { ok: false, errorKey: 'errorUrlscanScreenshotInvalid' };

      const value: ScreenshotSuccess = {
        ok: true,
        dataUrl: `data:${mimeType};base64,${bytesToBase64(bytes)}`,
        mimeType,
        size: bytes.byteLength,
      };
      setCached(uuid, value);
      return value;
    } catch {
      return { ok: false, errorKey: 'errorUrlscanUnavailable' };
    } finally {
      clearTimeout(timer);
    }
  });
}

export function resetUrlscanScreenshotCacheForTests(): void {
  screenshotCache.clear();
}
