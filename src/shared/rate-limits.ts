// Entegrasyon rate limit storage anahtarı, varsayılan yapılandırma ve aralık yardımcıları (Chrome-free).

export type IntegrationId = 'vt' | 'abuse';

export interface IntegrationRateLimitConfig {
  enabled: boolean;
  intervalMs: number;
  intervalCap: number;
}

export type IntegrationRateLimits = Record<IntegrationId, IntegrationRateLimitConfig>;

export const INTEGRATION_RATE_LIMITS_KEY = 'integrationRateLimits';

export const DEFAULT_RATE_LIMITS: IntegrationRateLimits = {
  vt: {
    enabled: true,
    intervalMs: 16_000,
    intervalCap: 1,
  },
  abuse: {
    enabled: false,
    intervalMs: 5_000,
    intervalCap: 1,
  },
};

export const INTERVAL_MS_MIN = 1_000;
export const INTERVAL_MS_MAX = 60_000;

export function clampIntervalMs(ms: number): number {
  const n = Number(ms);
  if (!Number.isFinite(n)) {
    return INTERVAL_MS_MIN;
  }
  return Math.min(INTERVAL_MS_MAX, Math.max(INTERVAL_MS_MIN, Math.round(n)));
}
