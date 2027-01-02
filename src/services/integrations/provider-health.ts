// Short-TTL provider health map — graceful degrade across scans (Wave 9 Balanced).

export type ProviderHealthStatus = 'ok' | 'degraded';

type HealthEntry = {
  status: ProviderHealthStatus;
  until: number;
  reason?: string;
};

const DEFAULT_TTL_MS = 2 * 60_000;
const HTTP_429_TTL_MS = 60_000;
const health = new Map<string, HealthEntry>();
/** Failures in a row (5xx, timeout, lost connection) before a source is skipped. */
const FAILURES_BEFORE_DEGRADE = 3;
/** Skip times: short at first, longer while the source keeps failing after each pause. */
const FAILURE_TTLS_MS = [30_000, 60_000, 120_000] as const;
/** Failures further apart than this are not "in a row". */
const STREAK_GAP_MS = 10 * 60_000;
const streaks = new Map<string, { failures: number; skips: number; lastAt: number }>();

/** Mark a provider degraded for a short TTL. */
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

/** Mark from a final HTTP status (post-retry): 429 at once, 5xx as one failure. No-op for others. */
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
    recordProviderFailure(integrationId, 'http-5xx');
  }
}

/**
 * Record one failed request. A single bad moment is not evidence of an outage, so the
 * source is skipped only after several in a row. Once a skip has ended, the first
 * failure skips it again, for longer.
 */
export function recordProviderFailure(
  integrationId: string,
  reason: 'http-5xx' | 'timeout' | 'network',
): void {
  if (isProviderDegraded(integrationId)) {
    return; // requests that were already on their way say nothing new
  }
  const known = streaks.get(integrationId);
  const streak = known && Date.now() - known.lastAt <= STREAK_GAP_MS
    ? known
    : { failures: 0, skips: 0, lastAt: 0 };
  streak.failures += 1;
  streak.lastAt = Date.now();
  streaks.set(integrationId, streak);
  if (streak.failures < FAILURES_BEFORE_DEGRADE) {
    return;
  }
  const ttl = FAILURE_TTLS_MS[Math.min(streak.skips, FAILURE_TTLS_MS.length - 1)];
  streak.skips += 1;
  markProviderDegraded(integrationId, reason, ttl);
}

/** An answer from the source (anything but 5xx) ends the streak of failures. */
export function recordProviderResponse(integrationId: string): void {
  streaks.delete(integrationId);
}

/**
 * A successful response ends an outage mark early. A 429 mark stays: a slow request
 * sent before the limit was hit can still succeed while the limit is in force.
 */
export function recordProviderRecovered(integrationId: string): void {
  if (health.get(integrationId)?.reason !== 'http-429') {
    health.delete(integrationId);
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

/** When a source that answered "too many requests" may be asked again; 0 while there is no such limit. */
export function rateLimitedUntil(integrationId: string): number {
  return getProviderDegradeReason(integrationId) === 'http-429' ? health.get(integrationId)!.until : 0;
}

/** Clear one provider so a user-initiated retry is not blocked by TTL. */
export function clearProviderDegraded(integrationId: string): void {
  health.delete(integrationId);
  streaks.delete(integrationId);
}

/** Test / SW restart — clear in-memory health. */
export function clearProviderHealthForTests(): void {
  health.clear();
  streaks.clear();
}
