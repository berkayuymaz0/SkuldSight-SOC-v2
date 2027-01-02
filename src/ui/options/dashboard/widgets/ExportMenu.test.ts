import { describe, expect, it } from 'vitest';

import { resolveTimeRange } from '@/ui/options/dashboard/data/time-range';
import { buildDashboardSelectors } from '@/ui/options/dashboard/data/selectors';
import {
  buildSocSummary,
  buildTopScannedIocs,
  eventsToCsv,
  eventsToJson,
  topIocsToCsv,
} from '@/ui/options/dashboard/widgets/ExportMenu';
import type { ScanEvent } from '@/shared/scan-events';

const NOW = Date.parse('2026-08-03T12:00:00Z');
const t = (key: string) => key;

const events: ScanEvent[] = [
  {
    v: 1,
    id: 'e1',
    ts: NOW,
    ioc: 'evil.com',
    kind: 'domain',
    verdict: 'malicious',
    source: 'popup',
    peers: [],
    durationMs: 50,
  },
  {
    v: 1,
    id: 'e2',
    ts: NOW - 1_000,
    ioc: 'evil.com',
    kind: 'domain',
    verdict: 'suspicious',
    source: 'popup',
    peers: [],
  },
  {
    v: 1,
    id: 'e3',
    ts: NOW - 2_000,
    ioc: 'evil.com',
    kind: 'domain',
    verdict: 'clean',
    source: 'content',
    peers: [],
  },
  {
    v: 1,
    id: 'e4',
    ts: NOW - 3_000,
    ioc: '9.9.9.9',
    kind: 'ip',
    verdict: 'malicious',
    source: 'batch',
    peers: [],
  },
  {
    v: 1,
    id: 'e5',
    ts: NOW - 4_000,
    ioc: 'flaky.example',
    kind: 'domain',
    verdict: 'error',
    source: 'popup',
    peers: [],
    errorKey: 'timeout',
  },
];

describe('ExportMenu helpers', () => {
  const selectors = buildDashboardSelectors({
    eventsRaw: events,
    analyticsRaw: null,
    batchesRaw: [],
    range: resolveTimeRange('7d', NOW),
    now: NOW,
  });

  it('builds CSV with header and formula-safe cells', () => {
    const csv = eventsToCsv(selectors);
    expect(csv.split('\n')[0]).toContain('ioc');
    expect(csv).toContain('evil.com');
    expect(csv).toContain('malicious');
    expect(csv.split('\n')[1]).toMatch(/,2026-08-03T12:00:00\.000Z$/);
  });

  it('guards CSV formula injection on IoC values', () => {
    const formulaEvents: ScanEvent[] = [
      {
        v: 1,
        id: 'f1',
        ts: NOW,
        ioc: '=cmd|/c calc',
        kind: 'domain',
        verdict: 'clean',
        source: 'popup',
        peers: [],
      },
    ];
    const formulaSelectors = buildDashboardSelectors({
      eventsRaw: formulaEvents,
      analyticsRaw: null,
      batchesRaw: [],
      range: resolveTimeRange('7d', NOW),
      now: NOW,
    });
    const csv = eventsToCsv(formulaSelectors);
    expect(csv).toContain("'=cmd|/c calc");
    expect(csv).not.toMatch(/(?:^|,)=cmd/m);
  });

  it('ranks most-scanned IoCs and keeps worst verdict', () => {
    const top = buildTopScannedIocs(events, 10);
    expect(top[0]?.ioc).toBe('evil.com');
    expect(top[0]?.count).toBe(3);
    expect(top[0]?.verdict).toBe('malicious');
    expect(top.some((x) => x.ioc === 'flaky.example')).toBe(false);
  });

  it('builds Top IoCs CSV with rank column', () => {
    const csv = topIocsToCsv(selectors);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('rank,ioc,kind,count,verdict');
    expect(lines[1]).toContain('1,evil.com,domain,3,malicious');
    expect(lines[2]).toContain('2,9.9.9.9,ip,1,malicious');
  });

  it('builds JSON payload with topScanned and topLists', () => {
    const json = JSON.parse(eventsToJson(selectors)) as {
      total: number;
      events: ScanEvent[];
      topScanned: Array<{ ioc: string; count: number }>;
      topLists: { domains: unknown[]; riskyIps: unknown[]; repeats: unknown[] };
    };
    expect(json.total).toBe(5);
    expect(json.topScanned[0]?.ioc).toBe('evil.com');
    expect(json.topScanned[0]?.count).toBe(3);
    expect(json.topLists.domains.length).toBeGreaterThan(0);
    expect(json.events[0]?.ioc).toBe('evil.com');
  });

  it('builds clipboard SOC summary with top IoC sections', () => {
    const summary = buildSocSummary(selectors, t);
    expect(summary).toContain('optDashExportSummaryTitle');
    expect(summary).toContain('optDashExportTopScanned');
    expect(summary).toContain('evil[.]com');
    expect(summary).not.toContain('evil.com');
    expect(summary).toContain('9[.]9[.]9[.]9');
    expect(buildSocSummary(selectors, t, false)).toContain('evil.com');
    expect(summary).toContain('optDashTimeRange: optDashRange7d');
    expect(summary).toContain('×3');
    expect(summary).toContain('optDashTopDomains');
    expect(summary).toContain('optDashTopRiskyIps');
  });
});
