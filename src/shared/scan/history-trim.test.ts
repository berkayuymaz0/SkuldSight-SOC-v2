import { describe, expect, it } from 'vitest';
import { ABUSECH_SOURCES, type AbusechResult } from '@/shared/integrations/abusech';

import {
  buildRecentHistoryItem,
  seedPayloadFromVtPresentation,
  trimErrorVars,
  trimPayloadForHistory,
  trimPresentationForHistory,
  trimUsomForHistory,
} from './history-trim';
import type { ScanPayload } from './legacy-payload';
import { applyPresentationToFlatPayload, type ScanPresentationView } from './presentation';
import { resolveAbuseDetail, resolvePeerDetail, resolveVtUiField } from './peer-slot-read';

describe('trimErrorVars', () => {
  it('returns undefined for null/empty objects', () => {
    expect(trimErrorVars(null)).toBeUndefined();
    expect(trimErrorVars(undefined)).toBeUndefined();
    expect(trimErrorVars({})).toBeUndefined();
  });

  it('keeps finite numbers and stringifies non-finite / non-number values', () => {
    expect(trimErrorVars({ n: 42, nan: Number.NaN, inf: Number.POSITIVE_INFINITY })).toEqual({
      n: 42,
      nan: 'NaN',
      inf: 'Infinity',
    });
  });

  it('caps key and value length', () => {
    const longKey = 'k'.repeat(80);
    const longVal = 'v'.repeat(400);
    const out = trimErrorVars({ [longKey]: longVal });
    expect(out).toBeDefined();
    const entry = Object.entries(out!)[0];
    expect(entry).toBeDefined();
    expect(entry![0].length).toBeLessThanOrEqual(40);
    expect(String(entry![1]).length).toBeLessThanOrEqual(200);
  });
});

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
  it('caps flat ioc and permalink lengths', () => {
    const item = buildRecentHistoryItem({
      ok: true,
      ioc: `https://example.com/${'a'.repeat(3000)}`,
      iocKind: 'url',
      threatLevel: 'clean',
      permalink: `https://www.virustotal.com/gui/url/${'b'.repeat(800)}`,
    });
    expect(item?.ioc?.length).toBeLessThanOrEqual(2048);
    expect(item?.permalink?.length).toBeLessThanOrEqual(512);
  });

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
  it.each(ABUSECH_SOURCES)('preserves $id details through context storage and recent history', ({ id, kinds }) => {
    const detail: AbusechResult = {
      ok: true, found: true, matches: [{
        indicator: 'test.example', malware: 'TestBot', threatType: 'botnet_cc',
        firstSeen: '2026-01-01T00:00:00.000Z', lastSeen: '', confidence: 90,
        tags: ['botnet'], reporter: 'researcher', status: 'online', fileName: 'sample.exe',
        fileType: 'exe', reportUrl: '',
      }],
    };
    const payload: ScanPayload = {
      ok: true, ioc: 'test.example', iocKind: kinds[0],
      presentation: {
        ok: true, ioc: 'test.example', iocKind: kinds[0],
        cards: [{ id, status: 'ok', signals: { listed: true, threatLevel: 'malicious' }, detail }],
      },
    };
    const context = trimPayloadForHistory(payload);
    const history = buildRecentHistoryItem(payload);
    for (const presentation of [context?.presentation, history?.presentation]) {
      const reopened: Record<string, unknown> = {};
      applyPresentationToFlatPayload(reopened, presentation);
      expect(resolvePeerDetail(reopened, id)).toEqual(detail);
    }
  });

  it.each(ABUSECH_SOURCES)('keeps $id no-data and error/pending statuses distinct', ({ id }) => {
    const trimmed = trimPresentationForHistory({
      ok: true, ioc: 'test.example', iocKind: 'domain', cards: [
        { id, status: 'ok', detail: { ok: true, found: false, matches: [] } },
        { id, status: 'error', detail: null, errorKey: 'errorAbusechRateLimit' },
        { id, status: 'pending', detail: null },
      ],
    });
    expect(trimmed?.cards).toEqual([
      { id, status: 'ok', detail: { ok: true, found: false, matches: [] } },
      { id, status: 'error', detail: null, errorKey: 'errorAbusechRateLimit' },
      { id, status: 'pending', detail: null },
    ]);
  });

  it('bounds abuse.ch history details and excludes unexpected fields and unsafe links', () => {
    const trimmed = trimPresentationForHistory({
      ok: true, ioc: 'test.example', iocKind: 'domain', cards: [{
        id: 'threatfox', status: 'ok', detail: {
          ok: true, found: true, unexpected: 'discard', matches: [null, ...Array.from({ length: 20 }, () => ({
            indicator: 'x'.repeat(3000), malware: 'x'.repeat(500), confidence: Infinity,
            tags: Array.from({ length: 20 }, () => 'x'.repeat(200)),
            reportUrl: 'https://evil.example/', unexpected: 'discard',
          }))],
        },
      }],
    });
    const detail = trimmed?.cards[0]?.detail as AbusechResult;
    expect(detail.matches).toHaveLength(10);
    expect(detail.matches[0]?.indicator).toHaveLength(2048);
    expect(detail.matches[0]?.malware).toHaveLength(256);
    expect(detail.matches[0]?.tags).toHaveLength(12);
    expect(detail.matches[0]?.tags[0]).toHaveLength(80);
    expect(detail.matches[0]?.confidence).toBeUndefined();
    expect(detail.matches[0]?.reportUrl).toBe('');
    expect(detail).not.toHaveProperty('unexpected');
    expect(detail.matches[0]).not.toHaveProperty('unexpected');
  });

  it('returns null for empty cards', () => {
    expect(
      trimPresentationForHistory({ ioc: 'x', iocKind: 'ip', ok: true, cards: [] }),
    ).toBeNull();
  });

  it('preserves card and top-level errorVars within size limits', () => {
    const bigVars: Record<string, string | number> = {};
    for (let i = 0; i < 20; i++) {
      bigVars[`key${i}`] = 'x'.repeat(400);
    }
    const trimmed = trimPresentationForHistory({
      ioc: '1.2.3.4',
      iocKind: 'ip',
      ok: false,
      errorKey: 'errorPeerTimeout',
      errorVars: { seconds: 30, ...bigVars },
      cards: [
        {
          id: 'abuse',
          status: 'error',
          detail: null,
          errorKey: 'errorRateLimited',
          errorVars: { retryAfter: 60, ...bigVars },
        },
      ],
    });

    expect(trimmed?.errorVars?.seconds).toBe(30);
    expect(Object.keys(trimmed?.errorVars || {}).length).toBeLessThanOrEqual(8);

    const card = trimmed?.cards?.[0];
    expect(card?.errorVars?.retryAfter).toBe(60);
    expect(Object.keys(card?.errorVars || {}).length).toBeLessThanOrEqual(8);
    for (const value of Object.values(card?.errorVars || {})) {
      if (typeof value === 'string') {
        expect(value.length).toBeLessThanOrEqual(200);
      }
    }
  });

  it('stubs VT presentation detail to avoid flat+presentation quota double-write', () => {
    const trimmed = trimPresentationForHistory({
      ioc: '1.1.1.1',
      iocKind: 'ip',
      ok: true,
      aggregateThreat: 'malicious',
      cards: [
        {
          id: 'vt',
          status: 'ok',
          signals: { threatLevel: 'malicious' },
          detail: {
            stats: {
              malicious: 5,
              suspicious: 1,
              undetected: 60,
              harmless: 0,
              timeout: 0,
              failure: 0,
              confirmedTimeout: 0,
              typeUnsupported: 0,
            },
            threatLevel: 'malicious',
            threatLevelVt: 'malicious',
            permalink: 'https://www.virustotal.com/gui/ip-address/1.1.1.1',
            reputation: -12,
            hero: {
              subtitle: 'Cloudflare',
              iocDisplay: '1.1.1.1',
              tagChips: [{ value: 'cdn', tone: 'neutral' }],
              chips: [{ type: 'label', value: 'malware' }],
            },
            details: [{ id: 'detailCountry', value: 'AU' }],
            engineBreakdown: {
              summary: { totalEngines: 66, vendorsFlagging: 6 },
              engines: Array.from({ length: 50 }, (_, i) => ({
                engine: `e${i}`,
                result: 'malicious',
                category: 'malicious',
              })),
            },
          },
        },
        {
          id: 'abuse',
          status: 'ok',
          detail: { abuseipdb: { ok: true, score: 0, totalReports: 0 } },
        },
      ],
    });

    const vt = trimmed?.cards?.find((c) => c.id === 'vt');
    const detail = vt?.detail as Record<string, unknown>;
    expect(detail?.stats).toMatchObject({ malicious: 5 });
    expect(detail?.threatLevel).toBe('malicious');
    expect(detail?.permalink).toContain('virustotal');
    expect(detail?.hero).toBeUndefined();
    expect(detail?.details).toBeUndefined();
    expect(detail?.engineBreakdown).toBeUndefined();
    expect(detail?.reputation).toBeUndefined();

    const abuse = trimmed?.cards?.find((c) => c.id === 'abuse');
    expect(
      (abuse?.detail as { abuseipdb?: { score?: number } })?.abuseipdb?.score,
    ).toBe(0);
  });

  it('preserves bounded URLScan result detail for history reopen', () => {
    const resultUrl = 'https://urlscan.io/result/0196d976-07f6-7aae-8a57-aa019145f31c/';
    const trimmed = trimPresentationForHistory({
      ioc: 'example.com',
      iocKind: 'domain',
      ok: true,
      cards: [
        {
          id: 'urlscan',
          status: 'ok',
          detail: {
            urlscan: {
              ok: true,
              found: true,
              total: 2,
              classification: 'malicious',
              latest: {
                uuid: '0196d976-07f6-7aae-8a57-aa019145f31c',
                scannedAt: '2026-01-01T00:00:00.000Z',
                pageUrl: 'https://example.com/',
                source: 'openphish',
                categories: ['phishing'],
                brands: ['Example Brand'],
                resultUrl,
              },
            },
          },
        },
      ],
    });

    const detail = trimmed?.cards[0]?.detail as {
      urlscan?: {
        classification?: string;
        latest?: { resultUrl?: string; source?: string; brands?: string[] };
      };
    };
    expect(detail.urlscan?.classification).toBe('malicious');
    expect(detail.urlscan?.latest?.resultUrl).toBe(resultUrl);
    expect(detail.urlscan?.latest?.source).toBe('openphish');
    expect(detail.urlscan?.latest?.brands).toEqual(['Example Brand']);
  });
});

describe('ADR-010 sparse wire → Recent reopen', () => {
  const richVtPresentation: ScanPresentationView = {
    ioc: '8.8.8.8',
    iocKind: 'ip',
    ok: true,
    aggregateThreat: 'clean',
    cards: [
      {
        id: 'vt',
        status: 'ok',
        signals: { threatLevel: 'clean' },
        detail: {
          stats: {
            malicious: 0,
            suspicious: 0,
            undetected: 70,
            harmless: 2,
            timeout: 0,
            failure: 0,
            confirmedTimeout: 0,
            typeUnsupported: 0,
          },
          threatLevel: 'clean',
          threatLevelVt: 'clean',
          permalink: 'https://www.virustotal.com/gui/ip-address/8.8.8.8',
          reputation: 0,
          hero: {
            subtitle: 'Google',
            iocDisplay: '8.8.8.8',
            tagChips: [],
            chips: [{ type: 'asn', value: 'AS15169' }],
          },
          details: [{ id: 'detailAsn', value: 'AS15169' }],
          engineBreakdown: {
            summary: { totalEngines: 72, vendorsFlagging: 0 },
            engines: [{ engine: 'A', result: 'clean', category: 'harmless' }],
          },
        },
      },
      {
        id: 'abuse',
        status: 'ok',
        signals: { score: 0, threatLevel: 'clean' },
        detail: { abuseipdb: { ok: true, score: 0, totalReports: 0 } },
      },
    ],
  };

  it('seeds flat list fields from VT presentation when wire is sparse', () => {
    const sparse: ScanPayload = {
      ok: true,
      ioc: '8.8.8.8',
      iocKind: 'ip',
      threatLevel: 'clean',
      presentation: richVtPresentation,
    };
    const seeded = seedPayloadFromVtPresentation(sparse, richVtPresentation);
    expect(seeded.stats?.undetected).toBe(70);
    expect(seeded.hero?.subtitle).toBe('Google');
    expect(seeded.details?.[0]?.value).toBe('AS15169');
    expect(seeded.engineBreakdown?.engines).toHaveLength(1);
  });

  it('trimPayloadForHistory seeds flat before stubbing presentation (context sticky)', () => {
    const sparse: ScanPayload = {
      ok: true,
      ioc: '8.8.8.8',
      iocKind: 'ip',
      threatLevel: 'clean',
      presentation: richVtPresentation,
    };
    const trimmed = trimPayloadForHistory(sparse);
    expect(trimmed?.hero?.subtitle).toBe('Google');
    expect(trimmed?.details?.[0]?.value).toBe('AS15169');
    expect(trimmed?.engineBreakdown?.engines?.[0]?.engine).toBe('A');
    expect(
      (trimmed?.presentation?.cards?.find((c) => c.id === 'vt')?.detail as { hero?: unknown })
        ?.hero,
    ).toBeUndefined();
    expect(
      (trimmed?.presentation?.cards?.find((c) => c.id === 'vt')?.detail as { stats?: unknown })
        ?.stats,
    ).toBeTruthy();

    const reopened: Record<string, unknown> = { ...trimmed };
    applyPresentationToFlatPayload(reopened, trimmed!.presentation!);
    expect(resolveVtUiField(reopened, 'hero')).toMatchObject({ subtitle: 'Google' });
    expect(resolveVtUiField(reopened, 'engineBreakdown')).toMatchObject({
      engines: [{ engine: 'A', result: 'clean', category: 'harmless' }],
    });
  });

  it('round-trips history item so resolveVtUiField still sees hero/details', () => {
    const sparse: ScanPayload = {
      ok: true,
      ioc: '8.8.8.8',
      iocKind: 'ip',
      threatLevel: 'clean',
      presentation: richVtPresentation,
    };
    const item = buildRecentHistoryItem(sparse);
    expect(item?.stats?.undetected).toBe(70);
    expect(item?.hero?.subtitle).toBe('Google');
    expect(item?.engineBreakdown?.engines?.[0]?.engine).toBe('A');
    expect(item?.presentation?.cards?.find((c) => c.id === 'vt')?.detail).toBeTruthy();
    expect(
      (item?.presentation?.cards?.find((c) => c.id === 'vt')?.detail as { hero?: unknown })?.hero,
    ).toBeUndefined();

    const reopened: Record<string, unknown> = {
      ok: true,
      ioc: item?.ioc,
      iocKind: item?.kind,
      threatLevel: item?.threatLevel,
      stats: item?.stats,
      details: item?.details,
      hero: item?.hero,
      presentation: item?.presentation,
    };
    applyPresentationToFlatPayload(reopened, item!.presentation!);
    expect(resolveVtUiField(reopened, 'hero')).toMatchObject({ subtitle: 'Google' });
    expect(resolveVtUiField<Array<{ value: string }>>(reopened, 'details')?.[0]?.value).toBe(
      'AS15169',
    );
    expect(resolveAbuseDetail(reopened)?.ok).toBe(true);
    expect(resolveAbuseDetail(reopened)?.score).toBe(0);
  });
});
