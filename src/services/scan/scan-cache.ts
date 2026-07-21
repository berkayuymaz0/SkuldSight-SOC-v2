import type { ScanPresetKind } from '@/shared/presets';
import { defaultIntegrationEnabledMap } from '@/shared/integrations/catalog';

import type { DetectedIoc } from '@/core/ioc/detect';
import type { ScanOptions } from './orchestrator';
import type { ScanResult } from './result';

const SCAN_CACHE_TTL_MS = 5 * 60 * 1000;
const SCAN_CACHE_MAX = 200;

interface ScanCacheEntry {
  result: ScanResult;
  expiresAt: number;
}

const scanCache = new Map<string, ScanCacheEntry>();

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
    detected.kind,
    detected.value,
    presetProfile ?? 'none',
    opts.skipExtras ? '1' : '0',
    formatSkipIdsForCacheKey(opts.skipIntegrationIds),
    opts.skipPolling ? '1' : '0',
    formatEnabledMapForCacheKey(enabledMap),
    asyncInclusionForCacheKey(opts),
  ].join('|');
}

export function getCachedScanResult(key: string): ScanResult | null {
  const entry = scanCache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    scanCache.delete(key);
    return null;
  }
  return entry.result;
}

export function setCachedScanResult(key: string, result: ScanResult): void {
  if (!result.ok) {
    return;
  }
  if (scanCache.has(key)) {
    scanCache.delete(key);
  }
  scanCache.set(key, { result, expiresAt: Date.now() + SCAN_CACHE_TTL_MS });
  while (scanCache.size > SCAN_CACHE_MAX) {
    const oldest = scanCache.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    scanCache.delete(oldest);
  }
}

/** Tüm in-memory scan cache girdilerini temizler (Heimdall toggle vb.). */
export function clearScanCache(): void {
  scanCache.clear();
}
