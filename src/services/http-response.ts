/** Limit decoded response bytes and body-read time, including chunked responses. */
export const PROVIDER_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
export const PROVIDER_BODY_TIMEOUT_MS = 15_000;

export async function readProviderResponseText(
  response: Response,
  signal?: AbortSignal | null,
  maxBytes = PROVIDER_MAX_RESPONSE_BYTES,
  timeoutMs = PROVIDER_BODY_TIMEOUT_MS,
): Promise<string> {
  const reader = response.body?.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const cancel = (): void => { void reader?.cancel().catch(() => {}); };
  try {
    if (Number(response.headers.get('Content-Length')) > maxBytes) {
      throw new Error('Provider response exceeds size limit');
    }
    const stopped = new Promise<never>((_resolve, reject) => {
      onAbort = () => {
        const error = new Error('Provider response aborted');
        error.name = 'AbortError';
        reject(error);
        cancel();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
      timer = setTimeout(() => {
        const error = new Error('Provider response timed out');
        error.name = 'TimeoutError';
        reject(error);
        cancel();
      }, timeoutMs);
    });
    const read = async (): Promise<string> => {
      if (!reader) {
        const text = await response.text();
        if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error('Provider response exceeds size limit');
        return text;
      }
      let total = 0;
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) throw new Error('Provider response exceeds size limit');
        chunks.push(value);
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return new TextDecoder().decode(bytes);
    };
    return await Promise.race([stopped, read()]);
  } catch (error) {
    cancel();
    throw error;
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    reader?.releaseLock();
  }
}
