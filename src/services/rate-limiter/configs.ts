// Rate limit aralığı sınırları ve entegrasyon retry yapılandırmaları.
// Retry SoT: catalog.retry (ADR-005 / ADR-013); RETRY_CONFIGS derived.

import {
  clampIntervalMs,
  INTERVAL_MS_MAX,
  INTERVAL_MS_MIN,
} from '@/shared/rate-limits';
import { INTEGRATION_CATALOG } from '@/shared/integrations/catalog';

import type { RetryConfig } from './types';

export { clampIntervalMs, INTERVAL_MS_MAX, INTERVAL_MS_MIN };

const FALLBACK_RETRY: RetryConfig = {
  maxAttempts: 2,
  backoffBaseMs: 2_000,
  backoffMaxMs: 8_000,
};

/** Derived from INTEGRATION_CATALOG[].retry — keep for http-client callers. */
export const RETRY_CONFIGS: Record<string, RetryConfig> = Object.fromEntries(
  INTEGRATION_CATALOG.map((e) => [
    e.id,
    e.retry
      ? {
          maxAttempts: e.retry.maxAttempts,
          backoffBaseMs: e.retry.backoffBaseMs,
          backoffMaxMs: e.retry.backoffMaxMs,
          ...(e.retry.retryOnStatus ? { retryOnStatus: e.retry.retryOnStatus } : {}),
        }
      : { ...FALLBACK_RETRY },
  ]),
);
