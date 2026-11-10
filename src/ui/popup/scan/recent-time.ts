// Recent list — absolute + relative timestamps.

import { t } from '@/i18n';

/** Absolute locale date-time for title / fallback. */
export function formatRecentDate(ts: unknown): string {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) {
    return '';
  }
  return new Date(n).toLocaleString();
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Relative label; falls back to short date after ~7 days. */
export function formatRecentRelative(ts: unknown, nowMs: number = Date.now()): string {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) {
    return '';
  }
  const delta = Math.max(0, nowMs - n);
  if (delta < MINUTE_MS) {
    return t('recentRelJustNow');
  }
  if (delta < HOUR_MS) {
    return t('recentRelMinutes', { n: Math.floor(delta / MINUTE_MS) });
  }
  if (delta < DAY_MS) {
    return t('recentRelHours', { n: Math.floor(delta / HOUR_MS) });
  }
  if (delta < 7 * DAY_MS) {
    return t('recentRelDays', { n: Math.floor(delta / DAY_MS) });
  }
  return new Date(n).toLocaleDateString();
}
