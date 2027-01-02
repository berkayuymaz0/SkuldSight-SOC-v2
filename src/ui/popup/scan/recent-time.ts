// Recent list — absolute + relative timestamps.

import { t, uiLocale } from '@/i18n';

/** Absolute locale date-time for title / fallback. */
export function formatRecentDate(ts: unknown): string {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) {
    return '';
  }
  return new Date(n).toLocaleString(uiLocale());
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Marks an element whose text is the relative form of `ts`. */
export function setRelativeTime(el: HTMLElement, ts: unknown): void {
  el.dataset.relTs = String(Number(ts) || 0);
  el.textContent = formatRecentRelative(ts);
}

/** Rewrites every marked label for the current time. */
export function refreshRelativeTimes(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-rel-ts]').forEach((el) => setRelativeTime(el, el.dataset.relTs));
}

/** Same limit as the scanner uses for a fresh VirusTotal report. */
const STALE_AFTER_DAYS = 90;

/** The stored age was true when the scan was saved; add the time that passed since. */
export function ageSince(
  freshness: { days?: number | null; stale?: boolean } | undefined,
  savedAt: unknown,
  nowMs: number = Date.now(),
): { days?: number | null; stale?: boolean } | undefined {
  const saved = Number(savedAt);
  if (freshness?.days == null || !Number.isFinite(saved) || saved <= 0) {
    return freshness;
  }
  const days = freshness.days + Math.floor(Math.max(0, nowMs - saved) / DAY_MS);
  return { days, stale: freshness.stale === true || days > STALE_AFTER_DAYS };
}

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
  return new Date(n).toLocaleDateString(uiLocale());
}
