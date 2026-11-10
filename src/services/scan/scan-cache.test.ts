// Scan cache — async-inclusion bit, skip ids, enable map segment ve temizleme.

import { beforeEach, describe, expect, it } from 'vitest';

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
});
