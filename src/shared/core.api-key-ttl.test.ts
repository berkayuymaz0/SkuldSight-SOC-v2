// API key TTL day choices, normalize, and expiry helper.

import { describe, expect, it, vi, afterEach } from 'vitest';

import {
  API_KEY_TTL_DAY_CHOICES,
  API_KEY_TTL_MS,
  DEFAULT_API_KEY_TTL_DAYS,
  apiKeyTtlMs,
  isApiKeyExpired,
  normalizeApiKeyTtlDays,
} from '@/shared/core';

describe('api key TTL helpers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes fixed day choices and 14-day default', () => {
    expect(API_KEY_TTL_DAY_CHOICES).toEqual([7, 14, 30, 60, 90, 180, 360]);
    expect(DEFAULT_API_KEY_TTL_DAYS).toBe(14);
    expect(API_KEY_TTL_MS).toBe(apiKeyTtlMs(14));
  });

  it('normalizes allowed days and falls back to 14', () => {
    expect(normalizeApiKeyTtlDays(7)).toBe(7);
    expect(normalizeApiKeyTtlDays('30')).toBe(30);
    expect(normalizeApiKeyTtlDays(90)).toBe(90);
    expect(normalizeApiKeyTtlDays(180)).toBe(180);
    expect(normalizeApiKeyTtlDays(360)).toBe(360);
    expect(normalizeApiKeyTtlDays(15)).toBe(14);
    expect(normalizeApiKeyTtlDays(undefined)).toBe(14);
    expect(normalizeApiKeyTtlDays('nope')).toBe(14);
  });

  it('isApiKeyExpired respects custom ttlMs', () => {
    vi.useFakeTimers();
    const now = 1_700_000_000_000;
    vi.setSystemTime(now);
    const savedAt = now - apiKeyTtlMs(7) - 1;

    expect(isApiKeyExpired(savedAt, apiKeyTtlMs(7))).toBe(true);
    expect(isApiKeyExpired(savedAt, apiKeyTtlMs(14))).toBe(false);
    expect(isApiKeyExpired(savedAt)).toBe(false);
  });
});
