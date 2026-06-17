// Paylaşılan HTTP fetch yardımcıları ve önbellek karşılaştırma araçları.

export const NEWS_FETCH_TIMEOUT_MS = 12_000;
/** RSS yanıtı için üst byte sınırı — bellek/CPU baskısını sınırlar. */
export const NEWS_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

// Belirtilen sürede yanıt gelmezse iptal edilen HTTP GET isteği yapar.
export async function fetchTextWithTimeout(
  url: string,
  timeoutMs: number,
  init: RequestInit = {},
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      ...init,
      headers: {
        Accept: '*/*',
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`[${url}] HTTP ${res.status}`);
    }
    const text = await readResponseTextWithLimit(res, NEWS_MAX_RESPONSE_BYTES);
    return text;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`[${url}] timeout`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function readResponseTextWithLimit(res: Response, maxBytes: number): Promise<string> {
  const body = res.body;
  if (!body) {
    const text = await res.text();
    if (text.length > maxBytes) {
      throw new Error('Feed response exceeds size limit');
    }
    return text;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value) {
      continue;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('Feed response exceeds size limit');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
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
