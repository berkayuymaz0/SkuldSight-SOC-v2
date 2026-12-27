// finalizePendingScanPayload — stuck pending → terminal error slots

import { describe, expect, it } from 'vitest';

import {
  finalizePendingOnUserCancel,
  finalizePendingScanPayload,
  finalizeWithTerminalResult,
} from '@/shared/scan/finalize-pending-payload';
import type { PendingFinalizablePayload } from '@/shared/scan/finalize-pending-payload';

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

  it('is a no-op passthrough when there is nothing pending', () => {
    const payload: PendingFinalizablePayload = {
      pendingPeers: [],
      asyncPeersPending: false,
      peerSlots: { vt: { status: 'ok' } },
    };
    const out = finalizePendingScanPayload(payload);
    expect(out.pendingPeers).toEqual([]);
    expect(out.asyncPeersPending).toBe(false);
    expect(out.peerSlots?.vt?.status).toBe('ok');
  });

  it('handles a payload with no pendingPeers, peerSlots, or presentation', () => {
    const payload: PendingFinalizablePayload = {};
    const out = finalizePendingScanPayload(payload);
    expect(out.pendingPeers).toEqual([]);
    expect(out.asyncPeersPending).toBe(false);
    expect(out.peerSlots).toBeUndefined();
    expect(out.presentation).toBeUndefined();
  });

  it('synthesizes an error slot for a pendingPeers id missing from peerSlots', () => {
    const payload: PendingFinalizablePayload = {
      pendingPeers: ['abuse'],
      peerSlots: { vt: { status: 'ok' } },
    };
    const out = finalizePendingScanPayload(payload);
    expect(out.peerSlots?.abuse).toMatchObject({
      status: 'error',
      errorKey: 'errorPeerTimeout',
    });
    expect(out.peerSlots?.vt?.status).toBe('ok');
  });

  it('synthesizes a demoted card for a pendingPeers id missing from presentation.cards', () => {
    const payload: PendingFinalizablePayload = {
      pendingPeers: ['usom'],
      peerSlots: { vt: { status: 'ok' } },
      presentation: {
        cards: [{ id: 'vt', status: 'ok' }],
      },
    };
    const out = finalizePendingScanPayload(payload);
    const usom = out.presentation?.cards?.find((c) => c.id === 'usom');
    expect(usom).toMatchObject({ status: 'error', errorKey: 'errorPeerTimeout' });
    expect(out.peerSlots?.usom).toMatchObject({ status: 'error', errorKey: 'errorPeerTimeout' });
  });

  it('leaves non-pending slots and cards untouched even when peerSlots exist', () => {
    const out = finalizePendingScanPayload({
      pendingPeers: [],
      peerSlots: {
        vt: { status: 'error', error: 'boom', errorKey: 'errorVtUnauthorized' },
      },
      presentation: {
        ioc: '1.2.3.4',
        iocKind: 'ip',
        ok: true,
        cards: [{ id: 'vt', status: 'error', error: 'boom', errorKey: 'errorVtUnauthorized', detail: null }],
      },
    });
    expect(out.peerSlots?.vt).toMatchObject({ status: 'error', errorKey: 'errorVtUnauthorized' });
    expect(out.presentation?.cards[0]).toMatchObject({
      status: 'error',
      errorKey: 'errorVtUnauthorized',
    });
  });

  it('uses a custom errorKey when provided', () => {
    const out = finalizePendingScanPayload(
      {
        pendingPeers: ['usom'],
        peerSlots: { usom: { status: 'pending' } },
      },
      { errorKey: 'errorPortDisconnected' },
    );
    expect((out.peerSlots?.usom as { errorKey?: string } | undefined)?.errorKey).toBe(
      'errorPortDisconnected',
    );
  });

  it('preserves an existing error/message on a pending slot instead of overwriting it', () => {
    const out = finalizePendingScanPayload({
      pendingPeers: ['usom'],
      peerSlots: {
        usom: { status: 'pending', error: 'already failing', errorKey: 'errorUsomRateLimit' },
      },
    });
    expect(out.peerSlots?.usom).toMatchObject({
      status: 'error',
      error: 'already failing',
      errorKey: 'errorUsomRateLimit',
    });
  });

  it('ignores empty-string ids in pendingPeers', () => {
    const payload: PendingFinalizablePayload = {
      pendingPeers: ['', 'usom'],
      peerSlots: { usom: { status: 'pending' } },
    };
    const out = finalizePendingScanPayload(payload);
    expect(out.peerSlots?.['']).toBeUndefined();
    expect(out.peerSlots?.usom?.status).toBe('error');
  });
});

describe('finalizePendingOnUserCancel', () => {
  it('demotes pending peers to skipped and marks them as stopped', () => {
    const out = finalizePendingOnUserCancel({
      ok: true,
      pendingPeers: ['usom'],
      asyncPeersPending: true,
      peerSlots: {
        vt: { status: 'ok' },
        usom: {
          status: 'pending',
          errorKey: 'errorPeerTimeout',
          errorVars: { peer: 'usom' },
        },
      },
      presentation: {
        cards: [
          { id: 'vt', status: 'ok' },
          {
            id: 'usom',
            status: 'pending',
            errorKey: 'errorPeerTimeout',
            errorVars: { peer: 'usom' },
          },
        ],
      },
    });
    expect(out.pendingPeers).toEqual([]);
    expect(out.asyncPeersPending).toBe(false);
    expect(out.peerSlots?.usom?.status).toBe('skipped');
    expect((out.peerSlots?.usom as { errorKey?: string } | undefined)?.errorKey).toBe('errorPeerStopped');
    expect((out.peerSlots?.usom as { errorVars?: unknown } | undefined)?.errorVars).toBeUndefined();
    const usomCard = out.presentation?.cards.find((c) => c.id === 'usom');
    expect(usomCard?.status).toBe('skipped');
    expect(usomCard?.errorVars).toBeUndefined();
    expect(out.peerSlots?.vt?.status).toBe('ok');
  });

  it('leaves non-pending slots untouched and handles empty payload', () => {
    expect(finalizePendingOnUserCancel({} as PendingFinalizablePayload).pendingPeers).toEqual([]);
    const out = finalizePendingOnUserCancel({
      pendingPeers: [''],
      peerSlots: { vt: { status: 'ok', errorKey: 'keep' } },
    });
    expect(out.peerSlots?.vt).toEqual({ status: 'ok', errorKey: 'keep' });
  });

  it('synthesizes a skipped slot for pendingPeers id missing from peerSlots', () => {
    const out = finalizePendingOnUserCancel({
      pendingPeers: ['abuse'],
      peerSlots: { vt: { status: 'ok' } } as Record<string, { status: string }>,
    });
    expect(out.peerSlots?.abuse).toEqual({ status: 'skipped', errorKey: 'errorPeerStopped' });
  });
});

describe('early result of a peer that is still enriching', () => {
  const payload = {
    pendingPeers: ['vt', 'usom'],
    peerSlots: { vt: { status: 'ok' } },
    presentation: { cards: [{ id: 'vt', status: 'ok' }, { id: 'usom', status: 'pending' }] },
  } as unknown as PendingFinalizablePayload;

  it.each([
    ['timeout', finalizePendingScanPayload, 'error'],
    ['user cancel', finalizePendingOnUserCancel, 'skipped'],
  ] as const)('is kept on %s', (_name, finalize, pendingBecomes) => {
    const out = finalize(payload);
    expect(out.peerSlots?.vt?.status).toBe('ok');
    expect(out.presentation?.cards?.map((c) => c.status)).toEqual(['ok', pendingBecomes]);
    expect(out.pendingPeers).toEqual([]);
  });
});

describe('finalizeWithTerminalResult', () => {
  const partial = { pendingPeers: ['urlhaus'], presentation: { cards: [{ id: 'urlhaus', status: 'pending' }] } };

  it('shows each source with its own error, not the last one', () => {
    const terminal = { presentation: { cards: [{ id: 'urlhaus', status: 'error', errorKey: 'errorUrlhaus' }] } };
    expect(finalizeWithTerminalResult<PendingFinalizablePayload>(partial, terminal, 'errorOtx').presentation?.cards)
      .toEqual([{ id: 'urlhaus', status: 'error', errorKey: 'errorUrlhaus' }]);
  });

  it('keeps the partial when the terminal result carries no cards', () => {
    expect(finalizeWithTerminalResult<PendingFinalizablePayload>(partial, {}, 'errorScanFailed').presentation?.cards?.[0])
      .toMatchObject({ id: 'urlhaus', status: 'error', errorKey: 'errorScanFailed' });
  });
});
