import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { defaultAnalytics, normalizeAnalytics } from '@/shared/analytics';
import { gunzipFromBase64 } from '@/shared/csv-pack';
import { BATCH_HISTORY_KEY } from '@/shared/storage-keys';
import {
  ANALYTICS_KEY,
  appendBatchHistoryAndRecent,
  applyScanStatEntryToAnalytics,
  MAX_BATCH_HISTORY_CSV_CHARS,
  normalizeBatchSummary,
  recordScanStatsMany,
} from './analytics';

describe('analytics verdict ownership', () => {
  it('retains unknown batch counts through the history boundary', () => {
    expect(normalizeBatchSummary({ counts: { clean: 1, unknown: 3 } }).counts).toMatchObject({ clean: 1, unknown: 3 });
  });
  beforeEach(() => { fakeBrowser.reset(); });
  it('counts unknown/no-data separately while preserving scan and kind totals', () => {
    const analytics = defaultAnalytics();
    for (const threatLevel of [undefined, 'unknown', 'unexpected', 'clean', 'suspicious', 'malicious']) {
      applyScanStatEntryToAnalytics(analytics, { kind: 'domain', threatLevel });
    }
    expect(analytics.totalScans).toBe(6);
    expect(analytics.byKind.domain).toBe(6);
    expect(analytics.threats).toEqual({ clean: 1, suspicious: 1, malicious: 1, unknown: 3 });
  });
  it('persists unknown counts through subsequent storage normalization', async () => {
    await recordScanStatsMany([{ kind: 'domain', threatLevel: 'unknown' }, { kind: 'domain', threatLevel: 'clean' }]);
    await recordScanStatsMany([{ kind: 'url', threatLevel: 'unknown' }]);
    const stored = await chrome.storage.local.get(ANALYTICS_KEY);
    expect(stored[ANALYTICS_KEY]).toMatchObject({ totalScans: 3, threats: { clean: 1, unknown: 2 } });
  });
  it('adds the new counter to legacy data without resetting historical totals', () => {
    const legacy = { totalScans: 100, threats: { malicious: 10, suspicious: 5, clean: 85 } };
    expect(normalizeAnalytics(legacy)).toMatchObject({ totalScans: 100, threats: { ...legacy.threats, unknown: 0 } });
  });
});

describe('batch history CSV storage', () => {
  beforeEach(() => { fakeBrowser.reset(); });
  // ~600 chars, like a real 42-column export row (see batch-csv buildBatchCsv).
  const row = (i: number) => {
    const url = `https://phish-${i}.example.com/login/verify?session=${'a'.repeat(20)}`;
    return [`iocs.txt,${i + 1},${url},${url},ok,${url},url,malicious,malicious,,9,1,55,7,0,,10,72,10/72,-12,no`,
      ',,,,,,phishing.generic/kit,HIGH,,2026-11-01 10:00:00,,2026-12-20 08:00:00,NL,,,,"phishing, login"',
      ',"detailFirstSeen: 2026-11-01 10:00:00 | detailLastAnalysis: 2026-12-20 08:00:00 | detailCountry: NL"',
      `,https://www.virustotal.com/gui/url/${'f'.repeat(64)},,2026-12-21T10:${String(i % 60).padStart(2, '0')}:00.000Z`].join('');
  };
  const csvOf = (n: number, mk = row) => ['h1,h2', ...Array.from({ length: n }, (_, i) => mk(i))].join('\r\n');

  it('stores a 250-row export that exceeds the plain cap in full, packed', async () => {
    const csv = csvOf(250);
    expect(csv.length).toBeGreaterThan(MAX_BATCH_HISTORY_CSV_CHARS);
    await appendBatchHistoryAndRecent({ id: 'b1', ts: 1, csv, csvFileName: 'x.csv' });
    const [entry] = (await chrome.storage.local.get(BATCH_HISTORY_KEY))[BATCH_HISTORY_KEY] as Array<Record<string, unknown>>;
    expect(entry!.csv).toBe('');
    expect(entry!.csvTruncated).toBe(false);
    expect(String(entry!.csvGz).length).toBeLessThan(MAX_BATCH_HISTORY_CSV_CHARS);
    expect(await gunzipFromBase64(String(entry!.csvGz))).toBe(csv);
  });

  it('falls back to plain CSV cut at a row boundary when even the packed form is too big', async () => {
    let seed = 7;
    const noise = () => Array.from({ length: 900 }, () => ((seed = (seed * 48271) % 2147483647) % 36).toString(36)).join('');
    const csv = csvOf(250, (i) => `${i},${noise()}`);
    await appendBatchHistoryAndRecent({ id: 'b2', ts: 1, csv });
    const [entry] = (await chrome.storage.local.get(BATCH_HISTORY_KEY))[BATCH_HISTORY_KEY] as Array<Record<string, unknown>>;
    expect(entry!.csvGz).toBeUndefined();
    expect(entry!.csvTruncated).toBe(true);
    const plain = String(entry!.csv);
    expect(plain.length).toBeLessThanOrEqual(MAX_BATCH_HISTORY_CSV_CHARS);
    expect(csv.startsWith(plain)).toBe(true);
    expect(csv.slice(plain.length, plain.length + 2)).toBe('\r\n');
  });
});
