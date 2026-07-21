import { describe, expect, it } from 'vitest';

import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';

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
  it('detects pending via slot, pendingPeers, and legacy usom async flag', () => {
    expect(isPeerPending({ peerSlots: { vt: { status: 'pending' } } }, 'vt')).toBe(true);
    expect(isPeerPending({ pendingPeers: ['abuse'] }, 'abuse')).toBe(true);
    expect(isPeerPending({ asyncPeersPending: true }, 'usom')).toBe(true);
    expect(isPeerPending({ asyncPeersPending: true }, 'vt')).toBe(false);
    expect(isPeerPending({ peerSlots: { vt: { status: 'ok' } } }, 'vt')).toBe(false);
  });
});
