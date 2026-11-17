import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchTextWithTimeout } from './cache';

describe('feed response lifecycle', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('ends a stalled body read on timeout even if the mocked transport ignores abort', async () => {
    vi.useFakeTimers();
    const cancelled = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({ cancel: cancelled }))));
    const result = fetchTextWithTimeout('https://example.com/feed', 100);
    const rejected = expect(result).rejects.toThrow(/timeout/i);
    await vi.advanceTimersByTimeAsync(101);
    await rejected;
    expect(cancelled).toHaveBeenCalled();
  });
  it('forwards external aborts during body reading and cancels the stream', async () => {
    const controller = new AbortController();
    const cancelled = vi.fn();
    const fetch = vi.fn(async () => new Response(new ReadableStream({ cancel: cancelled })));
    vi.stubGlobal('fetch', fetch);
    const result = fetchTextWithTimeout('https://example.com/feed', 1000, { signal: controller.signal });
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    controller.abort();
    await rejected;
    expect(cancelled).toHaveBeenCalled();
  });
});
