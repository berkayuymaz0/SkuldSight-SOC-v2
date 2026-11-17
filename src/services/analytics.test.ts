import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { defaultAnalytics, normalizeAnalytics } from '@/shared/analytics';
import { ANALYTICS_KEY, applyScanStatEntryToAnalytics, normalizeBatchSummary, recordScanStatsMany } from './analytics';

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
