// Short-TTL provider health map — graceful degrade across scans (Wave 9 Balanced).

export type ProviderHealthStatus = 'ok' | 'degraded';

type HealthEntry = {
  status: ProviderHealthStatus;
  until: number;
  reason?: string;
};

const DEFAULT_TTL_MS = 2 * 60_000;
const HTTP_429_TTL_MS = 60_000;
const HTTP_5XX_TTL_MS = 90_000;
const health = new Map<string, HealthEntry>();

/** Mark a provider degraded for a short TTL (timeouts / 5xx / 429). */
export function markProviderDegraded(
  integrationId: string,
  reason?: string,
  ttlMs = DEFAULT_TTL_MS,
): void {
  health.set(integrationId, {
    status: 'degraded',
    until: Date.now() + ttlMs,
    reason,
  });
}

/** Mark from a final HTTP status (post-retry). No-op for 2xx/other. */
export function markProviderDegradedFromHttpStatus(
  integrationId: string,
  status: number,
  retryAfterSec?: number,
): void {
  if (status === 429) {
    const fromHeader =
      typeof retryAfterSec === 'number' && Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(Math.round(retryAfterSec * 1000), 5 * 60_000)
        : HTTP_429_TTL_MS;
    markProviderDegraded(integrationId, 'http-429', fromHeader);
    return;
  }
  if (status >= 500 && status <= 599) {
    markProviderDegraded(integrationId, 'http-5xx', HTTP_5XX_TTL_MS);
  }
}

/** True when provider should be auto-skipped as degraded (not user-disabled). */
export function isProviderDegraded(integrationId: string): boolean {
  const entry = health.get(integrationId);
  if (!entry) {
    return false;
  }
  if (Date.now() > entry.until) {
    health.delete(integrationId);
    return false;
  }
  return entry.status === 'degraded';
}

/** Current degrade reason when still within TTL; otherwise undefined. */
export function getProviderDegradeReason(integrationId: string): string | undefined {
  if (!isProviderDegraded(integrationId)) {
    return undefined;
  }
  return health.get(integrationId)?.reason;
}

/** Clear one provider so a user-initiated retry is not blocked by TTL. */
export function clearProviderDegraded(integrationId: string): void {
  health.delete(integrationId);
}

/** Test / SW restart — clear in-memory health. */
export function clearProviderHealthForTests(): void {
  health.clear();
}
