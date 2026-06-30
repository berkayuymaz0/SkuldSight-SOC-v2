import type { ScanPresetKind } from '@/shared/presets';

import type { ScanPayload } from '@/services/integrations/vt';
import type { DetectedIoc } from '@/core/ioc/detect';
import type { ScanOptions } from './orchestrator';

const SCAN_CACHE_TTL_MS = 5 * 60 * 1000;
const SCAN_CACHE_MAX = 200;

interface ScanCacheEntry {
  result: ScanPayload;
  expiresAt: number;
}

const scanCache = new Map<string, ScanCacheEntry>();

export function buildScanCacheKey(
  detected: DetectedIoc,
  presetProfile: ScanPresetKind | null,
  opts: ScanOptions,
  heimdallEnabled = false,
): string {
  return [
    detected.kind,
    detected.value,
    presetProfile ?? 'none',
    opts.skipExtras ? '1' : '0',
    opts.includeAbuse === false ? '0' : '1',
    opts.skipPolling ? '1' : '0',
    heimdallEnabled ? '1' : '0',
  ].join('|');
}

export function getCachedScanResult(key: string): ScanPayload | null {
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

export function setCachedScanResult(key: string, result: ScanPayload): void {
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
