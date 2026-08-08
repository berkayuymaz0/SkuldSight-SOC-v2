import { describe, expect, it } from 'vitest';

import { hasAnyPendingPeer, isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';

describe('peerSlotStatus', () => {
  it('prefers peerSlots then presentation.cards', () => {
    expect(
      peerSlotStatus(
        {
          peerSlots: { vt: { status: 'ok' } },
          presentation: { cards: [{ id: 'vt', status: 'pending' }] },
        },
        'vt',
      ),
    ).toBe('ok');
    expect(
      peerSlotStatus({ presentation: { cards: [{ id: 'abuse', status: 'error' }] } }, 'abuse'),
    ).toBe('error');
    expect(peerSlotStatus(null, 'vt')).toBeUndefined();
  });
});

describe('isPeerPending', () => {
  it('detects pending via slot, pendingPeers, and legacy async flag (usom + abuse)', () => {
    expect(isPeerPending({ peerSlots: { vt: { status: 'pending' } } }, 'vt')).toBe(true);
    expect(isPeerPending({ pendingPeers: ['abuse'] }, 'abuse')).toBe(true);
    expect(isPeerPending({ asyncPeersPending: true }, 'usom')).toBe(true);
    expect(isPeerPending({ asyncPeersPending: true }, 'abuse')).toBe(true);
    expect(isPeerPending({ asyncPeersPending: true }, 'vt')).toBe(false);
    expect(isPeerPending({ peerSlots: { vt: { status: 'ok' } } }, 'vt')).toBe(false);
  });

  it('does not mark terminal Abuse as pending when only USOM is still async', () => {
    const payload = {
      asyncPeersPending: true,
      pendingPeers: ['usom'],
      peerSlots: {
        abuse: { status: 'ok' },
        usom: { status: 'pending' },
      },
    };
    expect(isPeerPending(payload, 'abuse')).toBe(false);
    expect(isPeerPending(payload, 'usom')).toBe(true);
  });
});

describe('hasAnyPendingPeer', () => {
  it('returns false for null/undefined/clean payloads', () => {
    expect(hasAnyPendingPeer(null)).toBe(false);
    expect(hasAnyPendingPeer(undefined)).toBe(false);
    expect(hasAnyPendingPeer({ peerSlots: { vt: { status: 'ok' } }, pendingPeers: [] })).toBe(
      false,
    );
  });

  it('detects asyncPeersPending, pendingPeers, peerSlots, and presentation cards', () => {
    expect(hasAnyPendingPeer({ asyncPeersPending: true })).toBe(true);
    expect(hasAnyPendingPeer({ pendingPeers: ['usom'] })).toBe(true);
    expect(hasAnyPendingPeer({ peerSlots: { abuse: { status: 'pending' } } })).toBe(true);
    expect(
      hasAnyPendingPeer({ presentation: { cards: [{ id: 'usom', status: 'pending' }] } }),
    ).toBe(true);
  });

  it('ignores stale asyncPeersPending when all known peers are terminal', () => {
    expect(
      hasAnyPendingPeer({
        asyncPeersPending: true,
        peerSlots: {
          abuse: { status: 'ok' },
          usom: { status: 'error' },
        },
      }),
    ).toBe(false);
  });
});

