import { afterEach, describe, expect, it, vi } from 'vitest';
import { readProviderResponseText } from './http-response';
afterEach(() => vi.useRealTimers());

describe('bounded provider body reads', () => {
  it('reads a valid multibyte JSON response', async () => {
    await expect(readProviderResponseText(new Response('{"text":"ş"}'))).resolves.toBe('{"text":"ş"}');
  });

  it('rejects oversized declared responses and cancels the stream', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ cancel }), { headers: { 'Content-Length': '100' } });
    await expect(readProviderResponseText(response, undefined, 10)).rejects.toThrow('size limit');
    expect(cancel).toHaveBeenCalled();
  });

  it('limits decoded bytes even with no length or a dishonest Content-Length', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('şşşş')); }, cancel,
    }), { headers: { 'Content-Length': '1' } });
    await expect(readProviderResponseText(response, undefined, 5)).rejects.toThrow('size limit');
    expect(cancel).toHaveBeenCalled();
  });

  it('times out a body that sends headers and then stalls', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const read = readProviderResponseText(new Response(new ReadableStream({ cancel })), undefined, 10, 20);
    const assertion = expect(read).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(20); await assertion;
    expect(cancel).toHaveBeenCalled();
  });

  it('aborts a stalled response without waiting for the body timeout', async () => {
    const controller = new AbortController(); const cancel = vi.fn();
    const read = readProviderResponseText(new Response(new ReadableStream({ cancel })), controller.signal);
    const assertion = expect(read).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort(); await assertion;
    expect(cancel).toHaveBeenCalled();
  });
});
