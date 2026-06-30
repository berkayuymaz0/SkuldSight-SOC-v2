// Scan cache — Heimdall flag segment ve temizleme.

import { beforeEach, describe, expect, it } from 'vitest';

import {
  buildScanCacheKey,
  clearScanCache,
  getCachedScanResult,
  setCachedScanResult,
} from './scan-cache';

describe('scan cache', () => {
  beforeEach(() => {
    clearScanCache();
  });

  it('buildScanCacheKey differs when Heimdall flag changes', () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const offKey = buildScanCacheKey(detected, null, {}, false);
    const onKey = buildScanCacheKey(detected, null, {}, true);
    expect(offKey).not.toBe(onKey);
    expect(offKey.endsWith('|0')).toBe(true);
    expect(onKey.endsWith('|1')).toBe(true);
  });

  it('clearScanCache removes cached scan results', () => {
    const detected = { kind: 'domain' as const, value: 'cached.example' };
    const key = buildScanCacheKey(detected, null, {}, true);
    setCachedScanResult(key, {
      ok: true,
      ioc: 'cached.example',
      iocKind: 'domain',
      stats: {
        malicious: 0,
        suspicious: 0,
        undetected: 0,
        harmless: 0,
        timeout: 0,
        failure: 0,
        confirmedTimeout: 0,
        typeUnsupported: 0,
      },
      threatLevel: 'clean',
    });
    expect(getCachedScanResult(key)).not.toBeNull();
    clearScanCache();
    expect(getCachedScanResult(key)).toBeNull();
  });
});
