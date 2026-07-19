// Rate limit aralığı sınırları ve entegrasyon retry yapılandırmaları.

import {
  clampIntervalMs,
  INTERVAL_MS_MAX,
  INTERVAL_MS_MIN,
} from '@/shared/rate-limits';

import type { RetryConfig } from './types';

export { clampIntervalMs, INTERVAL_MS_MAX, INTERVAL_MS_MIN };

export const RETRY_CONFIGS: Record<string, RetryConfig> = {
  vt: {
    maxAttempts: 3,
    backoffBaseMs: 16_000,
    backoffMaxMs: 60_000,
  },
  abuse: {
    maxAttempts: 2,
    backoffBaseMs: 2_000,
    backoffMaxMs: 8_000,
  },
  usom: {
    maxAttempts: 2,
    backoffBaseMs: 1_000,
    backoffMaxMs: 4_000,
  },
};
