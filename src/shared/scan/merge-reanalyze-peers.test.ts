import { describe, expect, it } from 'vitest';

import { mergePreservedPeersAfterVtReanalyze } from './merge-reanalyze-peers';

describe('mergePreservedPeersAfterVtReanalyze', () => {
  it('does not restore a stale Abuse verdict or slot over its fresh reanalysis card', () => {
    const previous: Record<string, unknown> = {
      threatLevelAbuse: 'malicious',
      peerSlots: { abuse: { status: 'ok', detail: { old: true } } },
      presentation: { cards: [
        { id: 'abuse', status: 'ok', signals: { threatLevel: 'malicious' } },
        { id: 'usom', status: 'ok', signals: { threatLevel: 'clean' } },
      ] },
    };
    const next: Record<string, unknown> = {
      ok: true, threatLevel: 'clean', presentation: {
        ok: true, ioc: '1.1.1.1', iocKind: 'ip', aggregateThreat: 'clean',
        cards: [{ id: 'abuse', status: 'ok', signals: { threatLevel: 'clean' }, detail: { fresh: true } }],
      },
    };
    const merged = mergePreservedPeersAfterVtReanalyze(previous, next);
    expect(merged.threatLevel).toBe('clean');
    expect(merged.threatLevelAbuse).toBeUndefined();
    expect(merged.peerSlots).toMatchObject({ abuse: { detail: { fresh: true } } });
  });

  it('keeps unknown verdicts neutral and ignores signals from failed preserved peers', () => {
    const previous: Record<string, unknown> = { threatLevelUsom: 'malicious', presentation: { cards: [
      { id: 'urlscan', status: 'ok', signals: { threatLevel: 'unknown' } },
      { id: 'usom', status: 'error', signals: { threatLevel: 'malicious' } },
    ] } };
    const next: Record<string, unknown> = { ok: true, threatLevel: 'unknown', presentation: {
      ioc: 'example.com', iocKind: 'domain', ok: true, cards: [{ id: 'vt', status: 'ok', detail: {} }],
    } };
    expect(mergePreservedPeersAfterVtReanalyze(previous, next).threatLevel).toBe('unknown');
  });

  it('keeps USOM card when reanalyze returns VT-only presentation', () => {
    const previous = {
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      threatLevel: 'malicious',
      threatLevelUsom: 'malicious',
      presentation: {
        ioc: 'example.com',
        iocKind: 'domain',
        ok: true,
        aggregateThreat: 'malicious',
        cards: [
          { id: 'vt', status: 'ok', signals: { threatLevel: 'clean' }, detail: { stats: {} } },
          {
            id: 'usom',
            status: 'ok',
            signals: { threatLevel: 'malicious', listed: true },
            detail: { usom: { ok: true, listed: true } },
          },
        ],
      },
      peerSlots: {
        vt: { status: 'ok' },
        usom: { status: 'ok', signals: { listed: true } },
      },
    };
    const next = {
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      threatLevel: 'clean',
      presentation: {
        ioc: 'example.com',
        iocKind: 'domain',
        ok: true,
        aggregateThreat: 'clean',
        cards: [
          {
            id: 'vt',
            status: 'ok',
            signals: { threatLevel: 'clean' },
            detail: { stats: { malicious: 0 } },
          },
        ],
      },
      peerSlots: {
        vt: { status: 'ok', detail: { stats: { malicious: 0 } } },
      },
    };

    const merged = mergePreservedPeersAfterVtReanalyze(
      previous as Record<string, unknown>,
      next as Record<string, unknown>,
    );
    const cards = (merged.presentation as { cards: Array<{ id: string }> }).cards;
    const ids = cards.map((c) => c.id).sort();
    expect(ids).toEqual(['usom', 'vt']);
    expect((merged.peerSlots as Record<string, unknown>).usom).toBeTruthy();
    expect(merged.threatLevel).toBe('malicious');
    expect((merged.presentation as { aggregateThreat: string }).aggregateThreat).toBe('malicious');
  });

  it('does not overwrite peer already present in reanalyze result', () => {
    const previous = {
      ok: true,
      ioc: '1.1.1.1',
      iocKind: 'ip',
      presentation: {
        ioc: '1.1.1.1',
        iocKind: 'ip',
        ok: true,
        cards: [
          { id: 'abuse', status: 'ok', signals: { score: 10 }, detail: { old: true } },
        ],
      },
    };
    const next = {
      ok: true,
      ioc: '1.1.1.1',
      iocKind: 'ip',
      presentation: {
        ioc: '1.1.1.1',
        iocKind: 'ip',
        ok: true,
        cards: [
          { id: 'vt', status: 'ok', detail: {} },
          { id: 'abuse', status: 'ok', signals: { score: 40 }, detail: { fresh: true } },
        ],
      },
    };
    const merged = mergePreservedPeersAfterVtReanalyze(
      previous as Record<string, unknown>,
      next as Record<string, unknown>,
    );
    const cards = (merged.presentation as { cards: Array<{ id: string; detail: unknown }> }).cards;
    const abuse = cards.find((c) => c.id === 'abuse');
    expect(abuse?.detail).toEqual({ fresh: true });
  });

  it('returns next unchanged when previous is null', () => {
    const next = {
      ok: true,
      ioc: 'x',
      presentation: { ioc: 'x', iocKind: 'domain', ok: true, cards: [] },
    } as Record<string, unknown>;
    expect(mergePreservedPeersAfterVtReanalyze(null, next)).toBe(next);
  });

  it('preserves slot-only peers as cards so hydrate does not drop them', () => {
    const previous: Record<string, unknown> = {
      peerSlots: {
        usom: {
          status: 'ok',
          signals: { threatLevel: 'malicious', listed: true },
          detail: { usom: { ok: true, listed: true } },
        },
      },
    };
    const next: Record<string, unknown> = {
      ok: true,
      threatLevel: 'clean',
      presentation: {
        ok: true,
        ioc: 'example.com',
        iocKind: 'domain',
        aggregateThreat: 'clean',
        cards: [{ id: 'vt', status: 'ok', signals: { threatLevel: 'clean' }, detail: {} }],
      },
      peerSlots: { vt: { status: 'ok' } },
    };
    const merged = mergePreservedPeersAfterVtReanalyze(previous, next);
    const cards = (merged.presentation as { cards: Array<{ id: string }> }).cards;
    expect(cards.map((c) => c.id).sort()).toEqual(['usom', 'vt']);
    expect((merged.peerSlots as Record<string, unknown>).usom).toBeTruthy();
    expect(merged.threatLevel).toBe('malicious');
  });

  describe('verdict and failed refreshes', () => {
    type Card = { id: string; status: string; signals?: { threatLevel: string }; detail: null };
    const card = (id: string, status: string, level?: string): Card => ({
      id, status, detail: null, ...(level ? { signals: { threatLevel: level } } : {}),
    });
    const payload = (cards: Card[], level: string): Record<string, unknown> => ({
      ok: true, ioc: '1.1.1.1', iocKind: 'ip', threatLevel: level,
      presentation: { ok: true, ioc: '1.1.1.1', iocKind: 'ip', aggregateThreat: level, cards },
    });

    it('keeps a malicious Abuse card when its refresh fails', () => {
      const merged = mergePreservedPeersAfterVtReanalyze(
        payload([card('vt', 'ok', 'clean'), card('abuse', 'ok', 'malicious')], 'malicious'),
        payload([card('vt', 'ok', 'clean'), card('abuse', 'error')], 'clean'),
      );
      expect(merged.threatLevel).toBe('malicious');
      expect(merged.peerSlots).toMatchObject({ abuse: { status: 'ok' } });
    });

    it('keeps the whole previous result when the VT report could not be read', () => {
      const previous = payload([card('vt', 'ok', 'malicious'), card('usom', 'ok', 'clean')], 'malicious');
      const next = payload([card('vt', 'error'), card('abuse', 'ok', 'clean')], 'unknown');
      expect(mergePreservedPeersAfterVtReanalyze(previous, next)).toBe(previous);
    });

    it('does not state "clean" while a preserved peer is still pending', () => {
      const merged = mergePreservedPeersAfterVtReanalyze(
        payload([card('vt', 'ok', 'clean'), card('usom', 'pending')], 'unknown'),
        payload([card('vt', 'ok', 'clean')], 'clean'),
      );
      expect(merged.threatLevel).toBe('unknown');
    });

    it('lets a fresh VT verdict replace the old one', () => {
      const merged = mergePreservedPeersAfterVtReanalyze(
        payload([card('vt', 'ok', 'malicious'), card('usom', 'ok', 'clean')], 'malicious'),
        payload([card('vt', 'ok', 'clean')], 'clean'),
      );
      expect(merged.threatLevel).toBe('clean');
    });
  });
});
