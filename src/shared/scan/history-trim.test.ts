import { describe, expect, it } from 'vitest';

import { buildRecentHistoryItem, trimPresentationForHistory, trimUsomForHistory } from './history-trim';
import type { ScanPayload } from './legacy-payload';
import type { ScanPresentationView } from './presentation';

describe('trimUsomForHistory', () => {
  it('keeps listed match summary', () => {
    const trimmed = trimUsomForHistory({
      ok: true,
      applicable: true,
      listed: true,
      totalCount: 1,
      match: { url: 'https://evil.example/path', type: 'domain', desc: 'x'.repeat(400) },
    });
    expect(trimmed?.ok).toBe(true);
    expect(trimmed?.listed).toBe(true);
    expect(String((trimmed?.match as { desc?: string })?.desc || '').length).toBeLessThanOrEqual(280);
  });

  it('keeps not-listed ok result', () => {
    expect(
      trimUsomForHistory({ ok: true, applicable: true, listed: false }),
    ).toEqual({
      ok: true,
      applicable: true,
      listed: false,
      totalCount: undefined,
      criticality: null,
    });
  });
});

describe('buildRecentHistoryItem', () => {
  it('persists usom + threatLevelUsom for domain scans', () => {
    const payload: ScanPayload = {
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      threatLevel: 'clean',
      stats: {
        malicious: 0,
        suspicious: 0,
        undetected: 10,
        harmless: 0,
        timeout: 0,
        failure: 0,
        confirmedTimeout: 0,
        typeUnsupported: 0,
      },
      usom: { ok: true, applicable: true, listed: false },
      threatLevelUsom: 'clean',
    };
    const item = buildRecentHistoryItem(payload);
    expect(item?.usom).toEqual({
      ok: true,
      applicable: true,
      listed: false,
      totalCount: undefined,
      criticality: null,
    });
    expect(item?.threatLevelUsom).toBe('clean');
  });

  it('persists abuse + usom for ip scans', () => {
    const payload: ScanPayload = {
      ok: true,
      ioc: '1.2.3.4',
      iocKind: 'ip',
      threatLevel: 'suspicious',
      abuseipdb: { ok: true, score: 40, totalReports: 2 },
      threatLevelAbuse: 'suspicious',
      threatLevelVt: 'clean',
      usom: { ok: true, applicable: true, listed: true, match: { url: '1.2.3.4' } },
      threatLevelUsom: 'malicious',
    };
    const item = buildRecentHistoryItem(payload);
    expect(item?.abuseipdb?.ok).toBe(true);
    expect(item?.usom?.listed).toBe(true);
    expect(item?.threatLevelUsom).toBe('malicious');
  });

  it('persists sandbox, freshness, and vtUnavailable', () => {
    const payload: ScanPayload = {
      ok: true,
      ioc: 'abc',
      iocKind: 'file',
      threatLevel: 'malicious',
      sandboxVerdicts: [
        { name: 'Boxer', category: 'malicious', confidence: 90, malwareNames: ['x'] },
      ],
      analysisFreshness: { days: 3, stale: true },
      vtObjectId: 'file-id',
      vtUnavailable: true,
    };
    const item = buildRecentHistoryItem(payload);
    expect(item?.sandboxVerdicts?.[0]?.name).toBe('Boxer');
    expect(item?.analysisFreshness).toEqual({ days: 3, stale: true });
    expect(item?.vtObjectId).toBe('file-id');
    expect(item?.vtUnavailable).toBe(true);
  });

  it('persists slim presentation when present', () => {
    const presentation: ScanPresentationView = {
      ioc: '9.9.9.9',
      iocKind: 'ip',
      ok: true,
      aggregateThreat: 'suspicious',
      cards: [
        {
          id: 'abuse',
          status: 'ok',
          signals: { score: 40, threatLevel: 'suspicious' },
          detail: { abuseipdb: { ok: true, score: 40, totalReports: 2 } },
        },
      ],
    };
    const payload: ScanPayload = {
      ok: true,
      ioc: '9.9.9.9',
      iocKind: 'ip',
      threatLevel: 'suspicious',
      abuseipdb: { ok: true, score: 40 },
      presentation,
    };
    const item = buildRecentHistoryItem(payload);
    expect(item?.presentation?.cards?.[0]?.id).toBe('abuse');
    expect(item?.presentation?.aggregateThreat).toBe('suspicious');
    expect(
      (item?.presentation?.cards?.[0]?.detail as { abuseipdb?: { score?: number } })?.abuseipdb
        ?.score,
    ).toBe(40);
  });
});

describe('trimPresentationForHistory', () => {
  it('returns null for empty cards', () => {
    expect(
      trimPresentationForHistory({ ioc: 'x', iocKind: 'ip', ok: true, cards: [] }),
    ).toBeNull();
  });
});
