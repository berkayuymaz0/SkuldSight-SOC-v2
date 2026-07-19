// Scan cache — Heimdall flag, skip ids, enable map segment ve temizleme.

import { beforeEach, describe, expect, it } from 'vitest';

import {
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

  it('buildScanCacheKey ignores Heimdall flag (feature force-off)', () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const offKey = buildScanCacheKey(detected, null, {}, false);
    const onKey = buildScanCacheKey(detected, null, {}, true);
    expect(offKey).toBe(onKey);
  });

  it('buildScanCacheKey differs when skipIntegrationIds change', () => {
    const detected = { kind: 'ip' as const, value: '8.8.8.8' };
    const none = buildScanCacheKey(detected, null, {}, false);
    const skipAbuse = buildScanCacheKey(detected, null, { skipIntegrationIds: ['abuse'] }, false);
    const skipVt = buildScanCacheKey(detected, null, { skipIntegrationIds: ['vt'] }, false);
    expect(none).not.toBe(skipAbuse);
    expect(skipAbuse).not.toBe(skipVt);
    expect(formatSkipIdsForCacheKey(['abuse', 'vt'])).toBe('abuse,vt');
    expect(formatSkipIdsForCacheKey(['vt', 'abuse'])).toBe('abuse,vt');
  });

  it('buildScanCacheKey differs when enabled map changes', () => {
    const detected = { kind: 'domain' as const, value: 'example.com' };
    const allOn = buildScanCacheKey(detected, null, {}, false, {
      vt: true,
      abuse: true,
      usom: true,
    });
    const usomOff = buildScanCacheKey(detected, null, {}, false, {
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
    const key = buildScanCacheKey(detected, null, {}, true);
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
});
