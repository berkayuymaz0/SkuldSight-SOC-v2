// Paylaşılan HTTP fetch yardımcıları ve önbellek karşılaştırma araçları.

export const NEWS_FETCH_TIMEOUT_MS = 12_000;

// Belirtilen sürede yanıt gelmezse iptal edilen HTTP GET isteği yapar.
export async function fetchTextWithTimeout(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`[${url}] HTTP ${res.status}`);
    }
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
