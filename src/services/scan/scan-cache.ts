import type { ScanPresetKind } from '@/shared/presets';
import { defaultIntegrationEnabledMap } from '@/shared/integrations/catalog';
import { prepareUrlForExternalScan } from '@/shared/ioc';

import type { DetectedIoc } from '@/core/ioc/detect';
import type { ScanOptions } from './orchestrator';
import type { ScanResult } from './result';

const SCAN_CACHE_TTL_MS = 5 * 60 * 1000;
/** A failed source is asked again soon, but not on every hover. */
const SCAN_CACHE_ERROR_TTL_MS = 30 * 1000;
const SCAN_CACHE_MAX = 200;

interface ScanCacheEntry {
  result: ScanResult;
  expiresAt: number;
}

const scanCache = new Map<string, ScanCacheEntry>();
// Captured in each prepared key so an old in-flight scan cannot refill a cleared cache.
let cacheGeneration = 0;

function presetCacheFingerprint(profile: ScanPresetKind | null): string {
  if (!profile) return 'none';
  return JSON.stringify([
    profile.relMode, profile.labels, profile.mitre,
    profile.abuseReports, profile.abuseWindowDays, profile.abuseOverallDays,
  ]);
}

/** Kararlı skip listesi segmenti (sıralı id'ler). */
export function formatSkipIdsForCacheKey(skipIntegrationIds?: string[]): string {
  if (!skipIntegrationIds?.length) {
    return 'none';
  }
  return [...new Set(skipIntegrationIds)].sort().join(',');
}

/** Katalog id'leri için kararlı enable map hash. */
export function formatEnabledMapForCacheKey(enabledMap?: Record<string, boolean>): string {
  const defaults = defaultIntegrationEnabledMap();
  const src = enabledMap ?? defaults;
  return Object.keys(defaults)
    .sort()
    .map((id) => `${id}:${src[id] !== false ? '1' : '0'}`)
    .join(',');
}

/**
 * Async-inclusion / phase completeness bit:
 * - `1`: sonuç async peer'ları içerir (streaming final veya Phase B sonrası)
 * - `0`: sync-only (Phase A; batch / reanalyze)
 */
export function asyncInclusionForCacheKey(opts: Pick<ScanOptions, 'skipAsyncPeers'>): '0' | '1' {
  return opts.skipAsyncPeers ? '0' : '1';
}

export function buildScanCacheKey(
  detected: DetectedIoc,
  presetProfile: ScanPresetKind | null,
  opts: ScanOptions,
  enabledMap?: Record<string, boolean>,
): string {
  return [
    cacheGeneration,
    detected.kind,
    detected.kind === 'url'
      ? prepareUrlForExternalScan(detected.value, opts.scanFullUrls === true)
      : detected.value,
    presetCacheFingerprint(presetProfile),
    detected.kind === 'url' && opts.scanFullUrls === true ? 'full-url' : 'redacted-url',
    opts.skipExtras ? '1' : '0',
    formatSkipIdsForCacheKey(opts.skipIntegrationIds),
    opts.skipPolling ? '1' : '0',
    formatEnabledMapForCacheKey(enabledMap),
    asyncInclusionForCacheKey(opts),
  ].join('|');
}

export function getCachedScanResult(key: string): ScanResult | null {
  if (!key.startsWith(`${cacheGeneration}|`)) return null;
  const entry = scanCache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() >= entry.expiresAt) {
    scanCache.delete(key);
    return null;
  }
  return entry.result;
}

function hasProviderDegradedStamp(result: ScanResult): boolean {
  const by = result.byIntegration;
  if (!by) return false;
  for (const entry of Object.values(by)) {
    if (entry && entry.errorKey === 'errorProviderDegraded') return true;
  }
  return false;
}

function hasProviderError(result: ScanResult): boolean {
  return Object.values(result.byIntegration ?? {}).some((entry) => entry?.status === 'error');
}

export function setCachedScanResult(key: string, result: ScanResult): void {
  if (!result.ok || !key.startsWith(`${cacheGeneration}|`)) {
    return;
  }
  // Health TTL is shorter than scan-cache TTL — don't persist degrade stamps.
  if (hasProviderDegradedStamp(result)) {
    return;
  }
  if (scanCache.has(key)) {
    scanCache.delete(key);
  }
  const ttl = hasProviderError(result) ? SCAN_CACHE_ERROR_TTL_MS : SCAN_CACHE_TTL_MS;
  scanCache.set(key, { result, expiresAt: Date.now() + ttl });
  while (scanCache.size > SCAN_CACHE_MAX) {
    const oldest = scanCache.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    scanCache.delete(oldest);
  }
}

/** Kısmi yenilemeden sonra bu IOC'nin eski sonuçlarını düşürür; diğer IOC'ler kalır. */
export function invalidateScanCacheFor(kind: string, value: string): void {
  const prefix = `${cacheGeneration}|${kind}|${value}|`;
  for (const key of scanCache.keys()) {
    if (key.startsWith(prefix)) scanCache.delete(key);
  }
}

/** Tüm in-memory scan cache girdilerini temizler (Heimdall toggle vb.). */
export function clearScanCache(): void {
  cacheGeneration++;
  scanCache.clear();
}
