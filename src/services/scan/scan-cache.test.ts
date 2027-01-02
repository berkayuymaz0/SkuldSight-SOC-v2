// Scan cache — async-inclusion bit, skip ids, enable map segment ve temizleme.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeScanPresetsStorage, resolvePresetForKind } from '@/shared/presets';

import {
  asyncInclusionForCacheKey,
  buildScanCacheKey,
  clearScanCache,
  formatEnabledMapForCacheKey,
  formatSkipIdsForCacheKey,
  getCachedScanResult,
  setCachedScanResult,
} from './scan-cache';

describe('scan cache', () => {
  beforeEach(() => {
    clearScanCache();
  });
  afterEach(() => vi.useRealTimers());

  it('separates resolved preset contents and ignores object insertion order', () => {
    const map = normalizeScanPresetsStorage(null);
    const quick = resolvePresetForKind(map, 'quick', 'ip');
    const analyst = resolvePresetForKind(map, 'analyst', 'ip');
    const detected = { kind: 'ip' as const, value: '8.8.8.8' };
    const key = buildScanCacheKey(detected, quick, {});
    expect(key).not.toBe(buildScanCacheKey(detected, analyst, {}));
    expect(key).not.toContain('[object Object]');
    expect(key).toBe(buildScanCacheKey(detected, {
      abuseOverallDays: quick.abuseOverallDays, abuseWindowDays: quick.abuseWindowDays,
      abuseReports: quick.abuseReports, mitre: quick.mitre, labels: quick.labels, relMode: quick.relMode,
    }, {}));
    for (const patch of [{ relMode: 'full' as const }, { labels: 'extended' as const }, { mitre: true },
      { abuseReports: true }, { abuseWindowDays: 90 }, { abuseOverallDays: 365 }]) {
      expect(key).not.toBe(buildScanCacheKey(detected, { ...quick, ...patch }, {}));
    }
  });

  it('includes URL privacy policy and keys the actual externally queried value', () => {
    const a = { kind: 'url' as const, value: 'https://example.com/Path?token=A#fragment' };
    const b = { ...a, value: 'https://example.com/Path?token=B' };
    const redacted = buildScanCacheKey(a, null, { scanFullUrls: false });
    expect(redacted).not.toContain('token=');
    expect(redacted).toBe(buildScanCacheKey(b, null, { scanFullUrls: false }));
    expect(redacted).not.toBe(buildScanCacheKey(a, null, { scanFullUrls: true }));
    expect(buildScanCacheKey(a, null, { scanFullUrls: true })).not.toBe(buildScanCacheKey(b, null, { scanFullUrls: true }));
  });

  it('keeps a result with a failed source only briefly', () => {
    vi.useFakeTimers();
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const key = buildScanCacheKey(detected, null, {});
    setCachedScanResult(key, {
      ok: true, ioc: detected.value, iocKind: detected.kind,
      byIntegration: { otx: { integrationId: 'otx', status: 'error', errorKey: 'errorOtxUnavailable' } },
    });
    expect(getCachedScanResult(key)).not.toBeNull();
    vi.advanceTimersByTime(31_000);
    expect(getCachedScanResult(key)).toBeNull();
  });

  it('rejects stale in-flight writes after cache invalidation', () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const previousKey = buildScanCacheKey(detected, null, {});
    clearScanCache();
    const nextKey = buildScanCacheKey(detected, null, {});
    const result = { ok: true, ioc: detected.value, iocKind: detected.kind, byIntegration: {} };
    setCachedScanResult(previousKey, result);
    expect(getCachedScanResult(previousKey)).toBeNull();
    expect(getCachedScanResult(nextKey)).toBeNull();
    setCachedScanResult(nextKey, result);
    expect(getCachedScanResult(nextKey)).toBe(result);
  });

  it('expires at the exact TTL boundary without extending on reads', () => {
    vi.useFakeTimers();
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const key = buildScanCacheKey(detected, null, {});
    const result = { ok: true, ioc: detected.value, iocKind: detected.kind, byIntegration: {} };
    setCachedScanResult(key, result);
    vi.advanceTimersByTime(5 * 60_000 - 1);
    expect(getCachedScanResult(key)).toBe(result);
    vi.advanceTimersByTime(1);
    expect(getCachedScanResult(key)).toBeNull();
  });

  it('buildScanCacheKey differs by async-inclusion / skipAsyncPeers', () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const full = buildScanCacheKey(detected, null, {});
    const syncOnly = buildScanCacheKey(detected, null, { skipAsyncPeers: true });
    expect(full).not.toBe(syncOnly);
    expect(asyncInclusionForCacheKey({})).toBe('1');
    expect(asyncInclusionForCacheKey({ skipAsyncPeers: true })).toBe('0');
    expect(full.endsWith('|1')).toBe(true);
    expect(syncOnly.endsWith('|0')).toBe(true);
  });

  it('buildScanCacheKey differs when skipIntegrationIds change', () => {
    const detected = { kind: 'ip' as const, value: '8.8.8.8' };
    const none = buildScanCacheKey(detected, null, {});
    const skipAbuse = buildScanCacheKey(detected, null, { skipIntegrationIds: ['abuse'] });
    const skipVt = buildScanCacheKey(detected, null, { skipIntegrationIds: ['vt'] });
    expect(none).not.toBe(skipAbuse);
    expect(skipAbuse).not.toBe(skipVt);
    expect(formatSkipIdsForCacheKey(['abuse', 'vt'])).toBe('abuse,vt');
    expect(formatSkipIdsForCacheKey(['vt', 'abuse'])).toBe('abuse,vt');
  });

  it('buildScanCacheKey differs when enabled map changes', () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const allOn = buildScanCacheKey(detected, null, {}, {
      vt: true,
      abuse: true,
      usom: true,
    });
    const usomOff = buildScanCacheKey(detected, null, {}, {
      vt: true,
      abuse: true,
      usom: false,
    });
    expect(allOn).not.toBe(usomOff);
    expect(formatEnabledMapForCacheKey({ vt: true, abuse: true, usom: false })).toContain(
      'usom:0',
    );
  });

  it('clearScanCache removes cached scan results', () => {
    const detected = { kind: 'domain' as const, value: 'cached.example' };
    const key = buildScanCacheKey(detected, null, { skipAsyncPeers: true });
    setCachedScanResult(key, {
      ok: true,
      ioc: 'cached.example',
      iocKind: 'domain',
      byIntegration: {
        vt: {
          integrationId: 'vt',
          status: 'ok',
          data: {
            detail: {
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
            },
            signals: { threatLevel: 'clean' },
          },
        },
      },
    });
    expect(getCachedScanResult(key)).not.toBeNull();
    clearScanCache();
    expect(getCachedScanResult(key)).toBeNull();
  });

  it('keeps URLScan.io peer data inside the existing whole-scan cache', () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const key = buildScanCacheKey(detected, null, {}, { urlscan: true });
    setCachedScanResult(key, {
      ok: true,
      ioc: detected.value,
      iocKind: detected.kind,
      byIntegration: {
        urlscan: {
          integrationId: 'urlscan',
          status: 'ok',
          data: {
            detail: {
              urlscan: {
                ok: true,
                found: true,
                total: 1,
                classification: 'unknown',
                latest: null,
              },
            },
          },
        },
      },
    });
    expect(
      getCachedScanResult(key)?.byIntegration.urlscan?.data?.detail,
    ).toMatchObject({ urlscan: { found: true, total: 1 } });
  });

  it('does not cache results that contain errorProviderDegraded peer stamps', () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const key = buildScanCacheKey(detected, null, {});
    setCachedScanResult(key, {
      ok: true,
      ioc: detected.value,
      iocKind: detected.kind,
      byIntegration: {
        vt: {
          integrationId: 'vt',
          status: 'ok',
          data: { detail: {}, signals: { threatLevel: 'clean' } },
        },
        abuse: {
          integrationId: 'abuse',
          status: 'error',
          error: 'Provider temporarily degraded',
          errorKey: 'errorProviderDegraded',
        },
      },
    });
    expect(getCachedScanResult(key)).toBeNull();
  });
});
