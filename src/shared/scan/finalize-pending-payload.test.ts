// finalizePendingScanPayload — stuck pending → terminal error slots

import { describe, expect, it } from 'vitest';

import { finalizePendingScanPayload } from '@/shared/scan/finalize-pending-payload';

describe('finalizePendingScanPayload', () => {
  it('clears pending flags and demotes pending slots/cards', () => {
    const out = finalizePendingScanPayload({
      ok: true,
      pendingPeers: ['usom'],
      asyncPeersPending: true,
      peerSlots: {
        vt: { status: 'ok' },
        usom: { status: 'pending' },
      },
      presentation: {
        ioc: '1.2.3.4',
        iocKind: 'ip',
        ok: true,
        cards: [
          { id: 'vt', status: 'ok', detail: {} },
          { id: 'usom', status: 'pending', detail: null },
        ],
      },
    });
    expect(out.pendingPeers).toEqual([]);
    expect(out.asyncPeersPending).toBe(false);
    expect(out.peerSlots?.usom?.status).toBe('error');
    expect((out.peerSlots?.usom as { errorKey?: string } | undefined)?.errorKey).toBe(
      'errorPeerTimeout',
    );
    expect(out.presentation?.cards.find((c) => c.id === 'usom')?.status).toBe('error');
    expect(out.peerSlots?.vt?.status).toBe('ok');
  });
});
