// Entegrasyon rate limit storage anahtarı, varsayılan yapılandırma ve aralık yardımcıları (Chrome-free).

import { defaultRateLimitsFromCatalog } from '@/shared/integrations/catalog';

/** Registry / catalog id — kapalı union yok (peer eklemeye açık). */
export type IntegrationId = string;

export interface IntegrationRateLimitConfig {
  enabled: boolean;
  intervalMs: number;
  intervalCap: number;
}

export type IntegrationRateLimits = Record<string, IntegrationRateLimitConfig>;

export const INTEGRATION_RATE_LIMITS_KEY = 'integrationRateLimits';

export const DEFAULT_RATE_LIMITS: IntegrationRateLimits = defaultRateLimitsFromCatalog();

export const INTERVAL_MS_MIN = 1_000;
export const INTERVAL_MS_MAX = 60_000;

export function clampIntervalMs(ms: number): number {
  const n = Number(ms);
  if (!Number.isFinite(n)) {
    return INTERVAL_MS_MIN;
  }
  return Math.min(INTERVAL_MS_MAX, Math.max(INTERVAL_MS_MIN, Math.round(n)));
}
