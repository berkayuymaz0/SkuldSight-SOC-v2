// Entegrasyon rate limit, retry ve storage şeması için paylaşılan tip tanımları.

export type {
  IntegrationId,
  IntegrationRateLimitConfig,
  IntegrationRateLimits,
} from '@/shared/rate-limits';

export interface RetryConfig {
  maxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
  retryOnStatus?: number[] | ((status: number) => boolean);
}
