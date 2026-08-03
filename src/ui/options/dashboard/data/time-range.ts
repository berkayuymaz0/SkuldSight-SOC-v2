// Dashboard zaman aralığı yardımcıları.

export type TimeRangeId = '24h' | '7d' | '30d' | 'all';

export interface TimeRangeWindow {
  id: TimeRangeId;
  /** null = tümü (filtre yok) */
  sinceMs: number | null;
  /** Karşılaştırma için önceki dönem başlangıcı */
  prevSinceMs: number | null;
  /** Karşılaştırma için önceki dönem bitişi (= sinceMs) */
  prevUntilMs: number | null;
}

const MS_HOUR = 60 * 60 * 1000;
const MS_DAY = 24 * MS_HOUR;

export function resolveTimeRange(id: TimeRangeId, now = Date.now()): TimeRangeWindow {
  if (id === 'all') {
    return { id, sinceMs: null, prevSinceMs: null, prevUntilMs: null };
  }
  const duration = id === '24h' ? MS_HOUR * 24 : id === '7d' ? MS_DAY * 7 : MS_DAY * 30;
  const sinceMs = now - duration;
  return {
    id,
    sinceMs,
    prevSinceMs: sinceMs - duration,
    prevUntilMs: sinceMs,
  };
}

export function inRange(ts: number, sinceMs: number | null, untilMs: number | null = null): boolean {
  if (sinceMs != null && ts < sinceMs) return false;
  if (untilMs != null && ts >= untilMs) return false;
  return true;
}
