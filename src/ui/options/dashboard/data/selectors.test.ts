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
    expect(view.kpi.total.pct).not.toBeNull();
    expect(view.threatTrend).toHaveLength(24);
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
    expect(view.threatTrend).toHaveLength(SCAN_EVENTS_DAYS_KEEP);
    expect(view.threatTrend.some((p) => p.malicious > 0)).toBe(true);
  });
});
