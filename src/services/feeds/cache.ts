// Paylaşılan HTTP fetch yardımcıları ve önbellek karşılaştırma araçları.

import { readProviderResponseText } from '../http-response';

export { NEWS_FETCH_TIMEOUT_MS } from '@/shared/feeds/timeouts';

/** RSS yanıtı için üst byte sınırı — bellek/CPU baskısını sınırlar. */
export const NEWS_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

// Belirtilen sürede yanıt gelmezse iptal edilen HTTP GET isteği yapar.
// Dış `init.signal` abort olursa AbortError yeniden fırlatılır (timeout ayrı maplenir).
export async function fetchTextWithTimeout(
  url: string,
  timeoutMs: number,
  init: RequestInit = {},
): Promise<string> {
  const controller = new AbortController();
  const external = init.signal;
  let abortedByExternal = false;
  const onExternalAbort = (): void => {
    abortedByExternal = true;
    controller.abort();
  };
  if (external) {
    if (external.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    external.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const { signal: _ignored, headers: initHeaders, ...restInit } = init;
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      ...restInit,
      signal: controller.signal,
      headers: {
        Accept: '*/*',
        ...(initHeaders ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`[${url}] HTTP ${res.status}`);
    }
    const text = await readProviderResponseText(res, controller.signal, NEWS_MAX_RESPONSE_BYTES, timeoutMs);
    return text;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      if (abortedByExternal || external?.aborted) {
        throw err;
      }
      throw new Error(`[${url}] timeout`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', onExternalAbort);
  }
}

// Öğe listesinden anahtar çözümleyiciyle görülmüş kayıt haritası oluşturur.
export function buildSeenKeyMap<T>(
  items: T[] | null | undefined,
  keyResolver: (item: T) => string,
): Record<string, boolean> {
  const seen: Record<string, boolean> = {};
  const list = Array.isArray(items) ? items : [];
  for (let i = 0; i < list.length; i++) {
    const key = keyResolver(list[i]!);
    if (key) {
      seen[key] = true;
    }
  }
  return seen;
}
