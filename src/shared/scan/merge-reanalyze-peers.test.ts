import { describe, expect, it } from 'vitest';

import { mergePreservedPeersAfterVtReanalyze } from './merge-reanalyze-peers';

describe('mergePreservedPeersAfterVtReanalyze', () => {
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
});
