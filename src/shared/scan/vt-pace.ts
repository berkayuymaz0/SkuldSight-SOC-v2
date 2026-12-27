// VirusTotal'in ayarlı hızına göre toplu tarama süresi tahmini.

import {
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
  normalizeIntegrationEnabledMap,
  resolveIntegrationEnabledRaw,
} from '@/shared/integrations/catalog';
import {
  DEFAULT_RATE_LIMITS,
  INTEGRATION_RATE_LIMITS_KEY,
  type IntegrationRateLimitConfig,
  type IntegrationRateLimits,
} from '@/shared/rate-limits';
import { storageGet } from '@/shared/storage-gateway';

/** Null while VirusTotal is off or its throttle is: no honest estimate then. */
export async function readVtPacing(): Promise<IntegrationRateLimitConfig | null> {
  const data = await storageGet([
    INTEGRATION_RATE_LIMITS_KEY,
    INTEGRATION_ENABLED_KEY,
    INTEGRATION_ENABLED_KEY_LEGACY,
  ]);
  const stored = data[INTEGRATION_RATE_LIMITS_KEY] as Partial<IntegrationRateLimits> | undefined;
  const pacing = { ...DEFAULT_RATE_LIMITS.vt!, ...stored?.vt };
  const enabled = normalizeIntegrationEnabledMap(resolveIntegrationEnabledRaw(data));
  return enabled.vt !== false && pacing.enabled ? pacing : null;
}

/** Minutes for this many lines: a batch asks VirusTotal once per line, whatever the preset. */
export function batchMinutes(lines: number, pacing: IntegrationRateLimitConfig): number {
  return (lines * pacing.intervalMs) / Math.max(1, pacing.intervalCap) / 60_000;
}
