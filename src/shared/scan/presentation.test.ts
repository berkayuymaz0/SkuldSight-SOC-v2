// shouldShowPeerCard + applyPresentationToFlatPayload

import { describe, expect, it } from 'vitest';

import {
  applyPresentationToFlatPayload,
  needsPresentationSync,
  shouldShowPeerCard,
  syncPresentationToRuntimePayload,
  type ScanPresentationView,
} from './presentation';

describe('shouldShowPeerCard', () => {
  it('hides disabled and skipped', () => {
    expect(shouldShowPeerCard({ status: 'disabled' })).toBe(false);
    expect(shouldShowPeerCard({ status: 'skipped' })).toBe(false);
  });

  it('shows when hasData unless disabled/skipped', () => {
    expect(shouldShowPeerCard({ hasData: true })).toBe(true);
    expect(shouldShowPeerCard({ status: 'ok', hasData: true })).toBe(true);
    // disabled/skipped win over hasData (explicit hide)
    expect(shouldShowPeerCard({ status: 'disabled', hasData: true })).toBe(false);
  });

  it('shows pending status or isPendingPeer', () => {
    expect(shouldShowPeerCard({ status: 'pending' })).toBe(true);
    expect(shouldShowPeerCard({ isPendingPeer: true })).toBe(true);
  });

  it('does not show on global asyncPeersPending alone (prefer isPendingPeer)', () => {
    expect(shouldShowPeerCard({ asyncPeersPending: true })).toBe(false);
    expect(shouldShowPeerCard({ isPendingPeer: true })).toBe(true);
  });

  it('shows ok and error', () => {
    expect(shouldShowPeerCard({ status: 'ok' })).toBe(true);
    expect(shouldShowPeerCard({ status: 'error' })).toBe(true);
  });

  it('hides unknown empty status', () => {
    expect(shouldShowPeerCard({})).toBe(false);
  });
});

describe('applyPresentationToFlatPayload', () => {
  it.each([
    [true, 8, 'malicious'],
    [true, 2, 'malicious'],
    [true, null, 'malicious'],
    [false, null, 'unknown'],
  ] as const)('corrects retained USOM listed=%s criticality=%s without changing stored data', (listed, criticality, expected) => {
    const original: ScanPresentationView = {
      ok: true, ioc: 'example.com', iocKind: 'domain', aggregateThreat: 'clean', cards: [
        { id: 'usom', status: 'ok', signals: { listed, threatLevel: 'clean' },
          detail: { usom: { ok: true, listed, criticality } } },
      ],
    };
    const payload: Record<string, unknown> = {};
    applyPresentationToFlatPayload(payload, original);
    expect(payload.threatLevel).toBe(expected);
    const view = payload.presentation as ScanPresentationView;
    expect(view.cards[0]?.signals?.threatLevel).toBe(expected);
    expect(original.cards[0]?.signals?.threatLevel).toBe('clean');
    expect(original.aggregateThreat).toBe('clean');
  });

  it('preserves other malicious providers when correcting an unlisted USOM result', () => {
    const payload: Record<string, unknown> = {};
    applyPresentationToFlatPayload(payload, { ok: true, ioc: 'example.com', iocKind: 'domain',
      aggregateThreat: 'malicious', cards: [
        { id: 'vt', status: 'ok', signals: { threatLevel: 'malicious' }, detail: {} },
        { id: 'usom', status: 'ok', signals: { listed: false, threatLevel: 'clean' }, detail: { usom: { ok: true, listed: false } } },
      ] });
    expect(payload.threatLevel).toBe('malicious');
  });

  it.each([
    [{ malicious: 3 }, 'malicious'],
    [{ malicious: 2 }, 'suspicious'],
    [{ suspicious: 1 }, 'suspicious'],
    [{ undetected: 60 }, 'clean'],
  ] as const)('preserves retained VT stats when no separate signal is stored %#', (stats, expected) => {
    const payload: Record<string, unknown> = {};
    applyPresentationToFlatPayload(payload, { ok: true, ioc: 'example.com', iocKind: 'domain',
      aggregateThreat: expected, cards: [
        { id: 'vt', status: 'ok', detail: { stats } },
        { id: 'usom', status: 'ok', signals: { listed: false, threatLevel: 'clean' }, detail: { usom: { ok: true, listed: false } } },
      ] });
    expect(payload.threatLevel).toBe(expected);
  });
  it('no-ops when presentation missing or empty cards', () => {
    const payload: Record<string, unknown> = { ioc: '1.1.1.1' };
    applyPresentationToFlatPayload(payload, null);
    applyPresentationToFlatPayload(payload, { ioc: 'x', iocKind: 'ip', ok: true, cards: [] });
    expect(payload.peerSlots).toBeUndefined();
  });

  it('writes peerSlots and threatLevel without flat peer bags', () => {
    const presentation: ScanPresentationView = {
      ioc: '1.2.3.4',
      iocKind: 'ip',
      ok: true,
      aggregateThreat: 'suspicious',
      cards: [
        {
          id: 'abuse',
          status: 'ok',
          signals: { score: 40, threatLevel: 'suspicious' },
          detail: { abuseConfidenceScore: 40 },
        },
        {
          id: 'usom',
          status: 'pending',
          detail: {},
        },
      ],
    };
    const payload: Record<string, unknown> = {
      // Stale bags from a prior timeout must not survive hydrate.
      usom: { ok: false, errorKey: 'errorPeerTimeout' },
      abuseipdb: { ok: false, errorKey: 'errorPeerTimeout' },
      threatLevelAbuse: 'malicious',
      threatLevelUsom: 'malicious',
      threatLevelVt: 'clean',
      peerSlots: { usom: { status: 'error', errorKey: 'errorPeerTimeout' } },
    };
    applyPresentationToFlatPayload(payload, presentation);
    expect(payload.threatLevel).toBe('suspicious');
    expect(payload.presentation).toBe(presentation);
    const slots = payload.peerSlots as Record<string, { status: string } | undefined>;
    expect(slots.abuse?.status).toBe('ok');
    expect(slots.usom?.status).toBe('pending');
    expect(payload.abuseipdb).toBeUndefined();
    expect(payload.usom).toBeUndefined();
    expect(payload.threatLevelAbuse).toBeUndefined();
    expect(payload.threatLevelUsom).toBeUndefined();
    expect(payload.threatLevelVt).toBeUndefined();
  });

  it('does not mark vtUnavailable (flat) on vt error — peerSlots only', () => {
    const presentation: ScanPresentationView = {
      ioc: 'evil.com',
      iocKind: 'domain',
      ok: false,
      cards: [
        {
          id: 'vt',
          status: 'error',
          error: 'rate limited',
          detail: {},
          signals: {},
        },
      ],
    };
    const payload: Record<string, unknown> = {};
    applyPresentationToFlatPayload(payload, presentation);
    expect(payload.vtUnavailable).toBeUndefined();
    const slots = payload.peerSlots as Record<string, { status: string } | undefined>;
    expect(slots.vt?.status).toBe('error');
  });

  it('clears leftover vtUnavailable when hydrating from cards', () => {
    const presentation: ScanPresentationView = {
      ioc: 'evil.com',
      iocKind: 'domain',
      ok: true,
      cards: [{ id: 'vt', status: 'ok', detail: {}, signals: {} }],
    };
    const payload: Record<string, unknown> = { vtUnavailable: true };
    applyPresentationToFlatPayload(payload, presentation);
    expect(payload.vtUnavailable).toBeUndefined();
  });
});

describe('needsPresentationSync', () => {
  const presentation: ScanPresentationView = {
    ioc: '1.2.3.4',
    iocKind: 'ip',
    ok: true,
    aggregateThreat: 'clean',
    cards: [
      { id: 'vt', status: 'ok', detail: {}, signals: { threatLevel: 'clean' } },
      { id: 'abuse', status: 'ok', detail: {}, signals: { score: 0 } },
    ],
  };

  it('is false when peerSlots already match presentation cards', () => {
    const payload: Record<string, unknown> = {
      presentation,
      peerSlots: {
        vt: { status: 'ok', detail: {}, signals: { threatLevel: 'clean' } },
        abuse: { status: 'ok', detail: {}, signals: { score: 0 } },
      },
    };
    expect(needsPresentationSync(payload)).toBe(false);
  });

  it('is true when peerSlots missing or id set stale', () => {
    expect(needsPresentationSync({ presentation })).toBe(true);
    expect(
      needsPresentationSync({
        presentation,
        peerSlots: { vt: { status: 'ok' } },
      }),
    ).toBe(true);
  });

  it('is true when residual flat peer bags remain', () => {
    expect(
      needsPresentationSync({
        presentation,
        peerSlots: {
          vt: { status: 'ok' },
          abuse: { status: 'ok' },
        },
        abuseipdb: { ok: false },
      }),
    ).toBe(true);
  });

  it('second sync is idempotent for slot ids', () => {
    const payload: Record<string, unknown> = { presentation };
    syncPresentationToRuntimePayload(payload, presentation);
    expect(needsPresentationSync(payload)).toBe(false);
    const slotsBefore = JSON.stringify(payload.peerSlots);
    syncPresentationToRuntimePayload(payload, presentation);
    expect(JSON.stringify(payload.peerSlots)).toBe(slotsBefore);
  });
});
