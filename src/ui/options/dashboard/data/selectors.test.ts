import { describe, expect, it } from 'vitest';

import {
  buildDashboardSelectors,
  HEATMAP_VISIBLE_DAYS,
} from '@/ui/options/dashboard/data/selectors';
import { resolveTimeRange } from '@/ui/options/dashboard/data/time-range';
import { SCAN_EVENTS_DAYS_KEEP, type ScanEvent } from '@/shared/scan-events';

const NOW = Date.parse('2026-08-03T12:00:00Z');

function evt(partial: Partial<ScanEvent> & Pick<ScanEvent, 'ioc' | 'kind' | 'ts'>): ScanEvent {
  return {
    v: 1,
    id: partial.id ?? `id-${partial.ts}`,
    ts: partial.ts,
    ioc: partial.ioc,
    kind: partial.kind,
    verdict: partial.verdict ?? 'clean',
    source: partial.source ?? 'popup',
    peers: partial.peers ?? [],
  };
}

describe('dashboard selectors', () => {
  it('retains neutral batch counts and defaults old history to zero unknown', () => {
    const view = buildDashboardSelectors({ eventsRaw: [], analyticsRaw: null,
      batchesRaw: [{ id: 'new', ts: NOW, total: 3, counts: { clean: 1, unknown: 2 } },
        { id: 'old', ts: NOW - 1, total: 1, counts: { clean: 1 } }], range: resolveTimeRange('all', NOW), now: NOW });
    expect(view.batches[0]?.counts).toMatchObject({ clean: 1, unknown: 2 });
    expect(view.batches[1]?.counts.unknown).toBe(0);
  });
  it('filters by time range and computes KPI deltas', () => {
    const events = [
      evt({ ioc: '1.1.1.1', kind: 'ip', ts: NOW - 2 * 60 * 60 * 1000, verdict: 'malicious' }),
      evt({ ioc: '2.2.2.2', kind: 'ip', ts: NOW - 30 * 60 * 60 * 1000, verdict: 'clean' }),
      evt({
        ioc: 'evil.com',
        kind: 'domain',
        ts: NOW - 3 * 60 * 60 * 1000,
        verdict: 'suspicious',
      }),
    ];
    const range = resolveTimeRange('24h', NOW);
    const view = buildDashboardSelectors({
      eventsRaw: events,
      analyticsRaw: null,
      batchesRaw: [],
      range,
      now: NOW,
    });
    expect(view.filtered).toHaveLength(2);
    expect(view.kpi.total.value).toBe(2);
    expect(view.kpi.malicious.value).toBe(1);
    expect(view.kpi.suspicious.value).toBe(1);
    // The log starts 30 h ago, so the previous 24 h are only partly known.
    expect(view.kpi.total.pct).toBeNull();
    expect(view.threatTrend).toHaveLength(25);
    expect(view.threatTrend.reduce((n, p) => n + p.malicious + p.suspicious, 0)).toBe(2);
  });

  it('builds top lists and peer stats from events', () => {
    const events = [
      evt({
        ioc: 'evil.com',
        kind: 'domain',
        ts: NOW,
        verdict: 'malicious',
        peers: [{ id: 'vt', status: 'ok' }],
      }),
      evt({
        ioc: 'evil.com',
        kind: 'domain',
        ts: NOW - 1000,
        verdict: 'malicious',
        peers: [{ id: 'vt', status: 'error', errorKey: 'errorRateLimited' }],
      }),
      evt({
        ioc: '9.9.9.9',
        kind: 'ip',
        ts: NOW - 2000,
        verdict: 'suspicious',
        peers: [{ id: 'abuse', status: 'ok', score: 80 }],
      }),
    ];
    const view = buildDashboardSelectors({
      eventsRaw: events,
      analyticsRaw: null,
      batchesRaw: [],
      range: resolveTimeRange('7d', NOW),
      now: NOW,
    });
    expect(view.topDomains[0]?.ioc).toBe('evil.com');
    expect(view.topDomains[0]?.count).toBe(2);
    expect(view.topRiskyIps[0]?.ioc).toBe('9.9.9.9');
    expect(view.peerStats.find((p) => p.id === 'vt')?.error).toBe(1);
  });

  it('falls back to analytics aggregates when event log empty', () => {
    const view = buildDashboardSelectors({
      eventsRaw: [],
      analyticsRaw: {
        version: 2,
        totalScans: 42,
        threats: { malicious: 3, suspicious: 4, clean: 35 },
        byKind: { ip: 10, domain: 20, url: 5, file: 7 },
        abuse: { lookups: 8, high: 1, elevated: 2 },
        byDay: { '2026-08-03': 5 },
        lastUpdated: NOW,
      },
      batchesRaw: [],
      range: resolveTimeRange('all', NOW),
      now: NOW,
    });
    expect(view.hasEvents).toBe(false);
    expect(view.kpi.total.value).toBe(42);
    expect(view.kindDonut.find((s) => s.kind === 'domain')?.value).toBe(20);
  });

  it('keeps heatmap at visible window and all-range threat trend at retention days', () => {
    const view = buildDashboardSelectors({
      eventsRaw: [
        evt({ ioc: 'a.com', kind: 'domain', ts: NOW, verdict: 'clean' }),
        evt({
          ioc: 'old.com',
          kind: 'domain',
          ts: NOW - 100 * 24 * 60 * 60 * 1000,
          verdict: 'malicious',
        }),
      ],
      analyticsRaw: null,
      batchesRaw: [],
      range: resolveTimeRange('all', NOW),
      now: NOW,
    });
    expect(view.heatmap).toHaveLength(HEATMAP_VISIBLE_DAYS);
    expect(view.threatTrend).toHaveLength(SCAN_EVENTS_DAYS_KEEP + 1);
    expect(view.threatTrend.some((p) => p.malicious > 0)).toBe(true);
  });

  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const build = (eventsRaw: ScanEvent[], id: '24h' | '7d' | '30d' | 'all', analyticsRaw: unknown = null, now = NOW) =>
    buildDashboardSelectors({ eventsRaw, analyticsRaw, batchesRaw: [], range: resolveTimeRange(id, now), now });

  it.each([['24h', 23.8 * HOUR], ['7d', 6.9 * DAY], ['30d', 29.9 * DAY], ['all', 179.9 * DAY]] as const)(
    'the %s chart adds up to the KPI total', (id, age) => {
      const now = NOW + 30 * 60_000;
      const view = build([evt({ ioc: 'a.com', kind: 'domain', ts: now - age }), evt({ ioc: 'b.com', kind: 'domain', ts: now })], id, null, now);
      expect(view.kpi.total.value).toBe(2);
      expect(view.threatTrend.reduce((n, p) => n + p.clean, 0)).toBe(2);
    });

  it('never shows all-time counters for a limited range', () => {
    const agg = { version: 2, totalScans: 42, threats: { malicious: 3 }, byKind: { ip: 42 } };
    const view = build([], '24h', agg);
    expect(view.kpi.total.value).toBe(0);
    expect(view.kpi.malicious.value).toBe(0);
    expect(view.kindDonut).toEqual([]);
    expect(build([], 'all', agg).kpi.total.value).toBe(42);
  });

  it('compares periods only when the log covers the previous one', () => {
    const week = [1, 2, 3, 8].map((d) => evt({ ioc: 'a.com', kind: 'domain', ts: NOW - d * DAY }));
    expect(build(week, '7d').kpi.total.pct).toBeNull();
    const old = evt({ ioc: 'a.com', kind: 'domain', ts: NOW - 20 * DAY });
    expect(build([...week, old], '7d').kpi.total.pct).toBe(200);
  });

  it('lists only sources that ran and sorts reversed batch events', () => {
    const view = build([
      evt({ ioc: 'old.com', kind: 'domain', ts: NOW - 2000, peers: [{ id: 'otx', status: 'disabled' }] }),
      evt({ ioc: 'new.com', kind: 'domain', ts: NOW - 1000, peers: [{ id: 'vt', status: 'ok' }] }),
    ], '7d');
    expect(view.peerStats.map((p) => p.id)).toEqual(['vt']);
    expect(view.filtered.map((e) => e.ioc)).toEqual(['new.com', 'old.com']);
  });

  it('takes the fuller of event log and daily counters for the heatmap', () => {
    // Daily counters are pruned against the real clock.
    const now = Date.now();
    const day = evt({ ioc: 'a.com', kind: 'domain', ts: now });
    const count = (n: number) => build([day], '7d', { version: 2, byDay: { [localDay(now)]: n } }, now).heatmap.at(-1)?.count;
    expect(count(9)).toBe(9);
    expect(count(0)).toBe(1);
  });
});

function localDay(ts: number): string {
  const d = new Date(ts);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

it('gives the error rate change in points and says when nothing can be compared', () => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const event = (id: number, ago: number, verdict: string) =>
    ({ v: 1, id: String(id), ts: now - ago * day, ioc: 'a.com', kind: 'domain', verdict, source: 'popup', peers: [] });
  const build = (events: unknown[]) =>
    buildDashboardSelectors({ eventsRaw: events, analyticsRaw: null, batchesRaw: [], range: resolveTimeRange('7d', now), now });
  const recent = [event(1, 1, 'error'), event(2, 2, 'clean')];
  const full = build([...recent, event(3, 8, 'error'), event(4, 9, 'clean'), event(5, 10, 'clean'), event(6, 11, 'clean'), event(7, 20, 'clean')]);
  expect(full.canCompare).toBe(true);
  // 25 % before, 50 % now: "+100 %" would read as if every scan failed.
  expect(full.kpi.errorRate.pct).toBeCloseTo(25);
  expect(build(recent).canCompare).toBe(false);
  expect(build(recent).kpi.errorRate.pct).toBeNull();
});
