/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inlineCacheKey } from '@/content/content-utils';
import { cs, INLINE_SCAN_CACHE_ERROR_TTL_MS, INLINE_SCAN_CACHE_MAX, INLINE_SCAN_CACHE_TTL_MS } from '@/content/state';
import { inlineScanCacheGet, inlineScanCacheSet } from './mount';

describe('inline scan cache', () => {
  beforeEach(() => { cs.inlineScanCache.clear(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('separates case-sensitive URL paths and queries but folds domain/hash case', () => {
    expect(inlineCacheKey('url', 'https://example.com/A?key=X')).not.toBe(inlineCacheKey('url', 'https://example.com/a?key=x'));
    expect(inlineCacheKey('domain', 'EXAMPLE.COM')).toBe(inlineCacheKey('domain', 'example.com'));
    expect(inlineCacheKey('file', 'ABCD')).toBe(inlineCacheKey('file', 'abcd'));
  });

  it('expires a result without extending its lifetime on reads', () => {
    inlineScanCacheSet('ioc', { ok: true, threatLevel: 'clean' });
    vi.advanceTimersByTime(INLINE_SCAN_CACHE_TTL_MS - 1);
    expect(inlineScanCacheGet('ioc')?.ok).toBe(true);
    vi.advanceTimersByTime(1);
    expect(inlineScanCacheGet('ioc')).toBeUndefined();
    expect(cs.inlineScanCache.size).toBe(0);
  });

  it('asks again soon when a source failed', () => {
    inlineScanCacheSet('ioc', { ok: true, presentation: { ioc: 'x', iocKind: 'ip', ok: true, cards: [
      { id: 'vt', status: 'error', detail: null }, { id: 'abuse', status: 'ok', detail: null },
    ] } });
    vi.advanceTimersByTime(INLINE_SCAN_CACHE_ERROR_TTL_MS);
    expect(inlineScanCacheGet('ioc')).toBeUndefined();
  });

  it('keeps its size bound and gives a fresh scan a new lifetime', () => {
    for (let i = 0; i <= INLINE_SCAN_CACHE_MAX; i++) inlineScanCacheSet(String(i), { ok: true });
    expect(cs.inlineScanCache.size).toBe(INLINE_SCAN_CACHE_MAX);
    expect(inlineScanCacheGet('0')).toBeUndefined();
    vi.advanceTimersByTime(INLINE_SCAN_CACHE_TTL_MS - 1);
    inlineScanCacheSet('1', { ok: true, threatLevel: 'malicious' });
    vi.advanceTimersByTime(1);
    expect(inlineScanCacheGet('1')?.threatLevel).toBe('malicious');
    expect(inlineScanCacheGet('2')).toBeUndefined();
  });
});
