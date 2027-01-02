import { uiLocale } from '@/i18n';

const ZONED = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z| UTC|[+-]\d{2}:?\d{2})$/;

/**
 * Provider timestamp in the reader's own time zone, with the zone named.
 * A value without a zone (USOM) is shown as received: guessing one would shift the hour.
 */
export function formatWhen(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!ZONED.test(raw)) {
    return raw.replace(/^(\d{4}-\d{2}-\d{2})T/, '$1 ');
  }
  const date = new Date(raw.replace(' UTC', 'Z').replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) {
    return raw;
  }
  return date.toLocaleString(uiLocale(), {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  });
}
