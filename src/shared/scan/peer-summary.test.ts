import { describe, expect, it } from 'vitest';

import {
  genericPeerSummaryI18nKey,
  resolvePeerSummaryKind,
  resolvePeerSummaryKindForPeer,
} from './peer-summary';

describe('resolvePeerSummaryKind', () => {
  it('maps pending / error / empty / ok', () => {
    expect(resolvePeerSummaryKind({ pending: true })).toBe('pending');
    expect(resolvePeerSummaryKind({ status: 'error' })).toBe('error');
    expect(resolvePeerSummaryKind({ ok: false })).toBe('error');
    expect(resolvePeerSummaryKind({ found: false })).toBe('empty');
    expect(resolvePeerSummaryKind({ found: true })).toBe('ok');
    expect(resolvePeerSummaryKind({ status: 'ok' })).toBe('ok');
  });

  it('prefers pending over error', () => {
    expect(resolvePeerSummaryKind({ pending: true, status: 'error', ok: false })).toBe('pending');
  });
});

describe('resolvePeerSummaryKindForPeer', () => {
  it('returns pending from slot or pendingPeers', () => {
    expect(
      resolvePeerSummaryKindForPeer(
        { peerSlots: { vt: { status: 'pending' } } },
        'vt',
      ),
    ).toBe('pending');
    expect(
      resolvePeerSummaryKindForPeer(
        { pendingPeers: ['abuse'], peerSlots: {} },
        'abuse',
      ),
    ).toBe('pending');
  });

  it('returns error for error slots', () => {
    expect(
      resolvePeerSummaryKindForPeer(
        { peerSlots: { urlscan: { status: 'error', errorKey: 'errorPeerTimeout' } } },
        'urlscan',
      ),
    ).toBe('error');
  });

  it('returns empty vs ok from found flag', () => {
    expect(
      resolvePeerSummaryKindForPeer(
        {
          peerSlots: {
            otx: { status: 'ok', detail: { found: false, ok: true } },
          },
        },
        'otx',
      ),
    ).toBe('empty');
    expect(
      resolvePeerSummaryKindForPeer(
        {
          peerSlots: {
            otx: { status: 'ok', detail: { found: true, ok: true, pulseCount: 3 } },
          },
        },
        'otx',
      ),
    ).toBe('ok');
  });
});

describe('genericPeerSummaryI18nKey', () => {
  it('maps pending/error only', () => {
    expect(genericPeerSummaryI18nKey('pending')).toBe('resultProvStatusPending');
    expect(genericPeerSummaryI18nKey('error')).toBe('resultProvStatusError');
    expect(genericPeerSummaryI18nKey('ok')).toBeNull();
    expect(genericPeerSummaryI18nKey('empty')).toBeNull();
  });
});
