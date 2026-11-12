// composePresentation unit tests

import { describe, expect, it } from 'vitest';

import { peerData } from '@/core/integrations';
import { composePresentation, composeAggregateThreat } from './compose';
import { toLegacyScanPayload } from './payload';
import type { ScanResult } from './result';

function baseResult(partial: Partial<ScanResult> & Pick<ScanResult, 'byIntegration'>): ScanResult {
  return {
    ok: true,
    ioc: '1.1.1.1',
    iocKind: 'ip',
    ...partial,
  };
}

describe('composeAggregateThreat', () => {
  it('does not hide an independent malicious match behind a clean IP score+level pair', () => {
    const result = baseResult({ byIntegration: {
      vt: { integrationId: 'vt', status: 'ok', data: peerData({}, { threatLevel: 'clean' }) },
      abuse: { integrationId: 'abuse', status: 'ok', data: peerData({}, { score: 0, threatLevel: 'clean' }) },
      threatfox: { integrationId: 'threatfox', status: 'ok', data: peerData({}, { listed: true, threatLevel: 'malicious' }) },
    } });
    expect(composeAggregateThreat(result)).toBe('malicious');
  });
  it('combines IP scored peer + leveled peer', () => {
    const result = baseResult({
      byIntegration: {
        abuse: {
          integrationId: 'abuse',
          status: 'ok',
          data: peerData({ abuseConfidenceScore: 80 }, { score: 80 }),
        },
        vt: {
          integrationId: 'vt',
          status: 'ok',
          data: peerData({}, { threatLevel: 'suspicious' }),
        },
      },
    });
    const threat = composeAggregateThreat(result);
    expect(threat).toBeTruthy();
  });
});

describe('composePresentation', () => {
  it('embeds legacy ≈ toLegacyScanPayload and cards ordered by catalog', () => {
    const result = baseResult({
      byIntegration: {
        vt: {
          integrationId: 'vt',
          status: 'ok',
          data: peerData(
            { stats: { malicious: 0, suspicious: 0, undetected: 1, harmless: 0 } },
            { threatLevel: 'clean' },
          ),
        },
        abuse: {
          integrationId: 'abuse',
          status: 'ok',
          data: peerData({ abuseConfidenceScore: 0 }, { score: 0, threatLevel: 'clean' }),
        },
      },
    });
    const presentation = composePresentation(result);
    const legacyDirect = toLegacyScanPayload(result);
    expect(presentation.legacy.ioc).toBe(legacyDirect.ioc);
    expect(presentation.legacy.iocKind).toBe(legacyDirect.iocKind);
    expect(presentation.cards.map((c) => c.id)).toEqual(
      expect.arrayContaining(['vt', 'abuse']),
    );
    expect(presentation.cards.findIndex((c) => c.id === 'vt')).toBeLessThan(
      presentation.cards.findIndex((c) => c.id === 'abuse'),
    );
  });

  it('adds pending cards for pendingPeerIds', () => {
    const result = baseResult({
      byIntegration: {
        vt: {
          integrationId: 'vt',
          status: 'ok',
          data: peerData({}, { threatLevel: 'clean' }),
        },
      },
    });
    const presentation = composePresentation(result, { pendingPeerIds: ['usom'] });
    expect(presentation.cards.some((c) => c.id === 'usom' && c.status === 'pending')).toBe(
      true,
    );
  });
});
