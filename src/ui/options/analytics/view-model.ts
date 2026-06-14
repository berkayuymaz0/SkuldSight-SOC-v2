// Options analitik paneli — görünüm modeli ve KPI verisi.

import { defaultAbuseAnalytics, normalizeAnalytics } from '@/shared/analytics';
import { iocKindLabel } from '@/shared/ioc';

import { KIND_ORDER, TIMELINE_DAYS } from '../state';
import { dayKey, t } from '../settings';

/** Tarih ekseninde kısa gün/ay etiketi üretir (ör. 13/06). */
function shortDayLabel(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}
/** IoC türü kodunu yerelleştirilmiş etikete çevirir. */
export function kindLabel(kind: string): string {
  return iocKindLabel(kind, t);
}
/** Tehdit seviyesi kodunu (malicious/suspicious/clean) yerelleştirilmiş metne çevirir. */
export function threatLevelLabel(level: string): string {
  if (level === 'malicious') return t('optThreatMalicious');
  if (level === 'suspicious') return t('optThreatSuspicious');
  return t('optThreatClean');
}
/** Ham analytics ve batch verisinden KPI ve grafikler için görünüm modeli oluşturur. */
export function buildAnalyticsView(analyticsRaw: unknown, batches: unknown) {
  const a = normalizeAnalytics(analyticsRaw);
  const batchList = Array.isArray(batches) ? batches : [];

  const days: Array<{ date: Date; key: string; count: number; label: string }> = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = TIMELINE_DAYS - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const k = dayKey(d.getTime());
    days.push({
      date: d,
      key: k,
      count: Number(a.byDay[k]) || 0,
      label: shortDayLabel(d),
    });
  }

  let topKind: string | null = null;
  let topKindCount = 0;
  KIND_ORDER.forEach((k) => {
    if (a.byKind[k] > topKindCount) {
      topKind = k;
      topKindCount = a.byKind[k];
    }
  });

  const latestBatch =
    batchList
      .slice()
      .sort((x, y) => (Number((y as { ts?: number })?.ts) || 0) - (Number((x as { ts?: number })?.ts) || 0))[0] ||
    null;

  return {
    totalScans: a.totalScans,
    threats: a.threats,
    byKind: a.byKind,
    abuse: a.abuse || defaultAbuseAnalytics(),
    days,
    topKind,
    topKindCount,
    latestBatch,
  };
}

export type AnalyticsView = ReturnType<typeof buildAnalyticsView>;
