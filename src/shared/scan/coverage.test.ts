import { describe, expect, it } from 'vitest';

import { coverageGaps, hasFailedPeer, isIncompleteVerdict } from './coverage';

const payload = (cards: Array<{ id: string; status: string; errorKey?: string }>) => ({
  presentation: { cards },
});

describe('coverageGaps', () => {
  it('names expired and stopped sources, but not ones that are off or never set up', () => {
    expect(coverageGaps(payload([
      { id: 'vt', status: 'ok' },
      { id: 'abuse', status: 'disabled', errorKey: 'errorAbuseKeyExpired' },
      { id: 'usom', status: 'skipped', errorKey: 'errorPeerStopped' },
      { id: 'otx', status: 'disabled', errorKey: 'errorOtxNoKey' },
      { id: 'urlscan', status: 'disabled' },
    ]))).toEqual({ expired: ['abuse'], stopped: ['usom'], vtNotAsked: false });
  });

  it('says so when VirusTotal is off or has no key', () => {
    expect(coverageGaps(payload([{ id: 'vt', status: 'disabled' }])).vtNotAsked).toBe(true);
    expect(coverageGaps(payload([{ id: 'vt', status: 'disabled', errorKey: 'errorVtNoKey' }])).vtNotAsked).toBe(true);
    expect(coverageGaps(payload([{ id: 'vt', status: 'disabled', errorKey: 'errorVtKeyExpired' }])))
      .toEqual({ expired: ['vt'], stopped: [], vtNotAsked: false });
  });

  it('prefers the live slot over the card', () => {
    expect(coverageGaps({
      peerSlots: { usom: { status: 'ok' } },
      presentation: { cards: [{ id: 'usom', status: 'skipped', errorKey: 'errorPeerStopped' }] },
    }).stopped).toEqual([]);
  });

  it('separates a finished but incomplete result from a running one', () => {
    expect(isIncompleteVerdict(payload([{ id: 'vt', status: 'error' }]))).toBe(true);
    expect(isIncompleteVerdict(payload([{ id: 'vt', status: 'pending' }]))).toBe(false);
    expect(isIncompleteVerdict(null)).toBe(false);
    expect(hasFailedPeer(payload([{ id: 'usom', status: 'error' }]))).toBe(true);
  });
});
