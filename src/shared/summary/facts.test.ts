// buildSummaryFacts unit tests.

import { beforeEach, describe, expect, it } from 'vitest';

import { clearSummaryContributorsForTests } from './contributors/registry';
import {
  ensureSummaryContributorsRegistered,
  resetSummaryContributorRegistrationForTests,
} from './contributors/register-all';
import { buildSummaryFacts } from './facts';

describe('buildSummaryFacts', () => {
  beforeEach(() => {
    clearSummaryContributorsForTests();
    resetSummaryContributorRegistrationForTests();
    ensureSummaryContributorsRegistered();
  });

  it('omits aggregate threat level when payload has none', () => {
    const bag = buildSummaryFacts({ ioc: '1.2.3.4', iocKind: 'ip' });
    expect(bag.core.threatLevel).toBe('');
  });

  it('prefers detailLastAnalysis over relative freshness', () => {
    const bag = buildSummaryFacts({
      ioc: '1.2.3.4',
      iocKind: 'ip',
      threatLevel: 'suspicious',
      analysisFreshness: { days: 3 },
      details: [{ id: 'detailLastAnalysis', value: '2026-01-15 12:00' }],
    });
    expect(bag.core.scannedAt).toBe('2026-01-15 12:00');
    expect(bag.core.analysisDays).toBe(3);
  });

  it('reads peer disabled status from presentation.cards', () => {
    const bag = buildSummaryFacts({
      iocKind: 'ip',
      presentation: { cards: [{ id: 'vt', status: 'disabled' }] },
      stats: { malicious: 1, suspicious: 0, undetected: 10, harmless: 5 },
    });
    expect(bag.byIntegration.vt?.status).toBe('disabled');
  });

  it('does not take Abuse permalink from stale flat bag while pending', () => {
    const bag = buildSummaryFacts({
      iocKind: 'ip',
      peerSlots: { abuse: { status: 'pending' } },
      abuseipdb: { ok: true, abuseLink: 'https://www.abuseipdb.com/check/1.2.3.4' },
    });
    expect(bag.core.links.some((l) => l.id === 'abuse')).toBe(false);
  });

  it('includes urlscan peer level from slot signals', () => {
    const bag = buildSummaryFacts({
      iocKind: 'domain',
      peerSlots: {
        urlscan: {
          status: 'ok',
          signals: { threatLevel: 'malicious' },
        },
      },
    });
    expect(bag.core.peerLevels.urlscan).toBe('malicious');
  });
});
