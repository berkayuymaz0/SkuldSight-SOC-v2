// Dashboard görünüm modeli — event log + agregatlardan türetilen selector'lar.

import { normalizeAnalytics, type Analytics } from '@/shared/analytics';
import {
  normalizeScanEvents,
  SCAN_EVENTS_DAYS_KEEP,
  type ScanEvent,
  type ScanEventKind,
  type ScanEventVerdict,
} from '@/shared/scan-events';
import { inRange, type TimeRangeId, type TimeRangeWindow } from './time-range';

/** Visible heatmap window — kept narrower than SCAN_EVENTS_DAYS_KEEP so square cells fit the narrow column. */
export const HEATMAP_VISIBLE_DAYS = 60;

export interface KpiDelta {
  value: number;
  prev: number;
  /** null = karşılaştırma yok (all) veya prev=0 */
  pct: number | null;
}

export interface KpiView {
  total: KpiDelta & { sparkline: number[] };
  malicious: KpiDelta & { sparkline: number[] };
  suspicious: KpiDelta & { sparkline: number[] };
  /** `pct` is in percentage points: the value is a percentage already. */
  errorRate: KpiDelta & { sparkline: number[] };
  abuseLookups: KpiDelta & { sparkline: number[] };
}

export interface ThreatTrendPoint {
  key: string;
  label: string;
  malicious: number;
  suspicious: number;
  clean: number;
  unknown: number;
  error: number;
}

export interface KindDonutSlice {
  kind: ScanEventKind;
  value: number;
}

export interface HeatmapCell {
  date: string;
  count: number;
}

export interface TopListItem {
  ioc: string;
  kind: ScanEventKind;
  count: number;
  verdict?: ScanEventVerdict;
}

export interface IntegrationPeerStats {
  id: string;
  ok: number;
  error: number;
  total: number;
  successRate: number;
  rateLimitHits: number;
}

export interface BatchSummaryView {
  id: string;
  ts: number;
  fileName: string;
  total: number;
  counts: {
    malicious: number;
    suspicious: number;
    clean: number;
    unknown: number;
    error: number;
    empty: number;
  };
}

export interface DashboardSelectors {
  rangeId: TimeRangeId;
  filtered: ScanEvent[];
  kpi: KpiView;
  threatTrend: ThreatTrendPoint[];
  kindDonut: KindDonutSlice[];
  heatmap: HeatmapCell[];
  topDomains: TopListItem[];
  topRiskyIps: TopListItem[];
  topRepeats: TopListItem[];
  peerStats: IntegrationPeerStats[];
  batches: BatchSummaryView[];
  hasEvents: boolean;
  /** The log covers the whole previous period, so changes are real. */
  canCompare: boolean;
}

const MS_HOUR = 60 * 60 * 1000;
const SPARKLINE_BUCKETS = 12;

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shortLabel(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function hourLabel(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:00`;
}

function emptyThreatPoint(key: string, label: string): ThreatTrendPoint {
  return {
    key,
    label,
    malicious: 0,
    suspicious: 0,
    clean: 0,
    unknown: 0,
    error: 0,
  };
}

function bumpThreatPoint(point: ThreatTrendPoint, verdict: ScanEvent['verdict']): void {
  if (verdict === 'malicious') point.malicious += 1;
  else if (verdict === 'suspicious') point.suspicious += 1;
  else if (verdict === 'error') point.error += 1;
  else if (verdict === 'unknown') point.unknown += 1;
  else if (verdict === 'clean') point.clean += 1;
}

function delta(value: number, prev: number, canCompare: boolean): KpiDelta {
  if (!canCompare) return { value, prev, pct: null };
  if (prev === 0) return { value, prev, pct: value === 0 ? 0 : null };
  return { value, prev, pct: ((value - prev) / prev) * 100 };
}

function countWhere(
  events: ScanEvent[],
  pred: (e: ScanEvent) => boolean,
): number {
  let n = 0;
  for (const e of events) if (pred(e)) n += 1;
  return n;
}

function bucketize(events: ScanEvent[], start: number, now: number): number[] {
  const out = Array.from({ length: SPARKLINE_BUCKETS }, () => 0);
  const span = Math.max(1, now - start);
  for (const e of events) {
    const idx = Math.min(
      SPARKLINE_BUCKETS - 1,
      Math.max(0, Math.floor(((e.ts - start) / span) * SPARKLINE_BUCKETS)),
    );
    out[idx] = (out[idx] ?? 0) + 1;
  }
  return out;
}

function filterEvents(events: ScanEvent[], sinceMs: number | null, untilMs: number | null = null): ScanEvent[] {
  if (sinceMs == null && untilMs == null) return events;
  return events.filter((e) => inRange(e.ts, sinceMs, untilMs));
}

function normalizeBatches(raw: unknown): BatchSummaryView[] {
  if (!Array.isArray(raw)) return [];
  const out: BatchSummaryView[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const src = item as Record<string, unknown>;
    const counts =
      src.counts && typeof src.counts === 'object'
        ? (src.counts as Record<string, unknown>)
        : {};
    out.push({
      id: String(src.id ?? `batch-${src.ts ?? Date.now()}`),
      ts: Number(src.ts) || 0,
      fileName: String(src.fileName ?? ''),
      total: Math.max(0, Number(src.total) || 0),
      counts: {
        malicious: Math.max(0, Number(counts.malicious) || 0),
        suspicious: Math.max(0, Number(counts.suspicious) || 0),
        clean: Math.max(0, Number(counts.clean) || 0),
        unknown: Math.max(0, Number(counts.unknown) || 0),
        error: Math.max(0, Number(counts.error) || 0),
        empty: Math.max(0, Number(counts.empty) || 0),
      },
    });
  }
  return out.sort((a, b) => b.ts - a.ts).slice(0, 5);
}

/** Buckets run from the window start to now, so the chart adds up to the KPI total. */
function buildThreatTrend(events: ScanEvent[], range: TimeRangeWindow, now: number): ThreatTrendPoint[] {
  // 24h uses hourly columns so a single-day line chart does not look empty.
  const hourly = range.id === '24h';
  const bucketStart = (ts: number): Date => {
    const d = new Date(ts);
    if (hourly) d.setMinutes(0, 0, 0);
    else d.setHours(0, 0, 0, 0);
    return d;
  };
  const points: ThreatTrendPoint[] = [];
  const byStart = new Map<number, ThreatTrendPoint>();
  const cursor = bucketStart(range.sinceMs ?? now - SCAN_EVENTS_DAYS_KEEP * 24 * MS_HOUR);
  while (cursor.getTime() <= now) {
    const ts = cursor.getTime();
    const point = emptyThreatPoint(
      hourly ? new Date(ts).toISOString() : dayKey(ts),
      hourly ? hourLabel(ts) : shortLabel(ts),
    );
    points.push(point);
    byStart.set(ts, point);
    // Calendar days are not always 24 h long; hours always are.
    if (hourly) cursor.setTime(ts + MS_HOUR);
    else cursor.setDate(cursor.getDate() + 1);
  }
  for (const e of events) {
    const p = byStart.get(bucketStart(e.ts).getTime());
    if (p) bumpThreatPoint(p, e.verdict);
  }
  return points;
}

function buildHeatmap(events: ScanEvent[], analytics: Analytics, now: number): HeatmapCell[] {
  const cells: HeatmapCell[] = [];
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const byDayFromEvents = new Map<string, number>();
  for (const e of events) {
    const k = dayKey(e.ts);
    byDayFromEvents.set(k, (byDayFromEvents.get(k) ?? 0) + 1);
  }
  for (let i = HEATMAP_VISIBLE_DAYS - 1; i >= 0; i--) {
    const d = new Date(start);
    d.setDate(start.getDate() - i);
    const key = dayKey(d.getTime());
    // The log can lose old events of a day (cap/quota) and the counters skip failed
    // scans, so each may be short: the larger one is the closer count.
    const fromEvents = byDayFromEvents.get(key) ?? 0;
    const fromAgg = Number(analytics.byDay[key]) || 0;
    cells.push({ date: key, count: Math.max(fromEvents, fromAgg) });
  }
  return cells;
}

const VERDICT_RANK: Record<ScanEventVerdict, number> = {
  malicious: 4,
  suspicious: 3,
  unknown: 2,
  clean: 1,
  error: 0,
};

/**
 * One row per IoC with its scan count and worst verdict, most scanned first.
 * Errors are skipped so a flaky lookup does not inflate the ranking.
 */
export function rankScannedIocs(events: ScanEvent[]): TopListItem[] {
  const counts = new Map<string, TopListItem & { verdict: ScanEventVerdict }>();
  for (const e of events) {
    if (e.verdict === 'error') continue;
    const key = `${e.kind}|${e.ioc}`;
    const cur = counts.get(key);
    if (cur) {
      cur.count += 1;
      if (VERDICT_RANK[e.verdict] > VERDICT_RANK[cur.verdict]) cur.verdict = e.verdict;
    } else {
      counts.set(key, { ioc: e.ioc, kind: e.kind, count: 1, verdict: e.verdict });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.ioc.localeCompare(b.ioc));
}

function topLists(events: ScanEvent[]): {
  topDomains: TopListItem[];
  topRiskyIps: TopListItem[];
  topRepeats: TopListItem[];
} {
  const all = rankScannedIocs(events);
  const rank = (x: TopListItem): number => VERDICT_RANK[x.verdict ?? 'error'];
  return {
    topDomains: all.filter((x) => x.kind === 'domain').slice(0, 8),
    // Stable sort: equal severity keeps the most-scanned order.
    topRiskyIps: all
      .filter((x) => x.kind === 'ip' && (x.verdict === 'malicious' || x.verdict === 'suspicious'))
      .sort((a, b) => rank(b) - rank(a))
      .slice(0, 8),
    topRepeats: all.filter((x) => x.count > 1).slice(0, 8),
  };
}

function peerStats(events: ScanEvent[]): IntegrationPeerStats[] {
  const map = new Map<string, IntegrationPeerStats>();
  for (const e of events) {
    for (const p of e.peers) {
      // A source that never ran has no success rate; listing it would read "0 %".
      if (p.status === 'skipped' || p.status === 'disabled' || p.status === 'pending') continue;
      let row = map.get(p.id);
      if (!row) {
        row = { id: p.id, ok: 0, error: 0, total: 0, successRate: 0, rateLimitHits: 0 };
        map.set(p.id, row);
      }
      row.total += 1;
      if (p.status === 'ok') row.ok += 1;
      if (p.status === 'error') {
        row.error += 1;
        if (
          p.errorKey &&
          (p.errorKey.toLowerCase().includes('429') ||
            p.errorKey.toLowerCase().includes('rate') ||
            p.errorKey.toLowerCase().includes('quota'))
        ) {
          row.rateLimitHits += 1;
        }
      }
    }
  }
  return [...map.values()]
    .map((r) => ({
      ...r,
      successRate: r.total > 0 ? (r.ok / r.total) * 100 : 0,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Ham storage verisinden dashboard görünüm modeli üretir. */
export function buildDashboardSelectors(input: {
  eventsRaw: unknown;
  analyticsRaw: unknown;
  batchesRaw: unknown;
  range: TimeRangeWindow;
  now?: number;
}): DashboardSelectors {
  const now = input.now ?? Date.now();
  // Newest first: earlier versions stored batch scans in reverse order.
  const events = normalizeScanEvents(input.eventsRaw, { now }).sort((a, b) => b.ts - a.ts);
  const analytics = normalizeAnalytics(input.analyticsRaw);
  const batches = normalizeBatches(input.batchesRaw);
  // Compare only when the log reaches back over the whole previous period; a new
  // install or a trimmed log would otherwise show invented growth.
  const oldestTs = events[events.length - 1]?.ts;
  const canCompare =
    input.range.prevSinceMs != null && oldestTs != null && oldestTs <= input.range.prevSinceMs;
  const filtered = filterEvents(events, input.range.sinceMs);
  const prev = canCompare
    ? filterEvents(events, input.range.prevSinceMs, input.range.prevUntilMs)
    : [];

  const total = filtered.length;
  const prevTotal = prev.length;
  const mal = countWhere(filtered, (e) => e.verdict === 'malicious');
  const prevMal = countWhere(prev, (e) => e.verdict === 'malicious');
  const susp = countWhere(filtered, (e) => e.verdict === 'suspicious');
  const prevSusp = countWhere(prev, (e) => e.verdict === 'suspicious');
  const err = countWhere(filtered, (e) => e.verdict === 'error');
  const prevErr = countWhere(prev, (e) => e.verdict === 'error');
  const errorRate = total > 0 ? (err / total) * 100 : 0;
  const prevErrorRate = prevTotal > 0 ? (prevErr / prevTotal) * 100 : 0;

  // The aggregate counters are all-time totals, so they may only stand in for "all".
  const useAgg = input.range.id === 'all' && events.length === 0;
  const isAbuse = (e: ScanEvent): boolean =>
    e.kind === 'ip' && e.peers.some((p) => p.id === 'abuse' && p.status === 'ok');
  const abuseLookups = countWhere(filtered, isAbuse);
  const prevAbuse = countWhere(prev, isAbuse);
  // Every sparkline shares one time axis.
  const sparkStart = input.range.sinceMs ?? filtered[filtered.length - 1]?.ts ?? now;
  const spark = (pred: (e: ScanEvent) => boolean): number[] =>
    bucketize(filtered.filter(pred), sparkStart, now);
  const totalSpark = spark(() => true);
  const errorSpark = spark((e) => e.verdict === 'error');
  const kpi: KpiView = {
    total: {
      ...delta(useAgg ? analytics.totalScans : total, prevTotal, canCompare),
      sparkline: totalSpark,
    },
    malicious: {
      ...delta(useAgg ? analytics.threats.malicious : mal, prevMal, canCompare),
      sparkline: spark((e) => e.verdict === 'malicious'),
    },
    suspicious: {
      ...delta(useAgg ? analytics.threats.suspicious : susp, prevSusp, canCompare),
      sparkline: spark((e) => e.verdict === 'suspicious'),
    },
    errorRate: {
      value: errorRate,
      prev: prevErrorRate,
      pct: canCompare && prevTotal > 0 ? errorRate - prevErrorRate : null,
      sparkline: errorSpark.map((n, i) => (totalSpark[i] ? (n / totalSpark[i]!) * 100 : 0)),
    },
    abuseLookups: {
      ...delta(useAgg ? analytics.abuse.lookups : abuseLookups, prevAbuse, canCompare),
      sparkline: spark(isAbuse),
    },
  };

  const kindCounts: Record<ScanEventKind, number> = { ip: 0, domain: 0, url: 0, file: 0 };
  if (useAgg) {
    kindCounts.ip = analytics.byKind.ip;
    kindCounts.domain = analytics.byKind.domain;
    kindCounts.url = analytics.byKind.url;
    kindCounts.file = analytics.byKind.file;
  } else {
    for (const e of filtered) {
      kindCounts[e.kind] += 1;
    }
  }

  const lists = topLists(filtered);

  return {
    rangeId: input.range.id,
    filtered,
    kpi,
    threatTrend: buildThreatTrend(filtered, input.range, now),
    kindDonut: (Object.keys(kindCounts) as ScanEventKind[])
      .map((kind) => ({ kind, value: kindCounts[kind] }))
      .filter((s) => s.value > 0),
    heatmap: buildHeatmap(events, analytics, now),
    ...lists,
    peerStats: peerStats(filtered),
    batches,
    hasEvents: events.length > 0,
    canCompare,
  };
}
