import { describe, expect, it } from 'vitest';

import { resolveAbuseDetail, resolveUsomDetail } from '@/shared/scan/peer-slot-read';
import { applyPeerLookupResponse } from './peer-lookup';

describe('applyPeerLookupResponse', () => {
  function canonicalPayload(aggregate: string, abuseLevel?: string): Record<string, unknown> {
    return { ok: true, ioc: '8.8.8.8', iocKind: 'ip', threatLevel: aggregate,
      presentation: { ioc: '8.8.8.8', iocKind: 'ip', ok: true, aggregateThreat: aggregate,
        cards: [
          { id: 'vt', status: 'ok', signals: { threatLevel: 'clean' }, detail: null },
          ...(abuseLevel ? [{ id: 'abuse', status: 'ok', signals: { threatLevel: abuseLevel, score: 90 }, detail: null }] : []),
        ] },
    };
  }

  it('updates the aggregate verdict when a fresh Abuse result changes a clean history entry', () => {
    const payload = canonicalPayload('clean');
    applyPeerLookupResponse(payload, { ok: true, integrationId: 'abuse', status: 'ok',
      data: { detail: { abuseipdb: { ok: true, score: 90 } }, signals: { score: 90, threatLevel: 'malicious' } } });
    expect(payload.threatLevel).toBe('malicious');
    expect((payload.presentation as { aggregateThreat: string }).aggregateThreat).toBe('malicious');
    expect(payload.abuseipdb).toBeUndefined();
  });
  it('allows a refreshed provider verdict to decrease without preserving its stale aggregate', () => {
    const payload = canonicalPayload('malicious', 'malicious');
    applyPeerLookupResponse(payload, { ok: true, integrationId: 'abuse', status: 'ok',
      data: { detail: { abuseipdb: { ok: true, score: 0 } }, signals: { score: 0, threatLevel: 'clean' } } });
    expect(payload.threatLevel).toBe('clean');
  });
  it('retains an independent malicious provider while refreshing Abuse to clean', () => {
    const payload = canonicalPayload('malicious');
    (payload.presentation as { cards: unknown[] }).cards.push({ id: 'threatfox', status: 'ok',
      signals: { threatLevel: 'malicious', listed: true }, detail: { ok: true, found: true } });
    applyPeerLookupResponse(payload, { ok: true, integrationId: 'abuse', status: 'ok',
      data: { detail: { abuseipdb: { ok: true, score: 0 } }, signals: { score: 0, threatLevel: 'clean' } } });
    expect(payload.threatLevel).toBe('malicious');
  });
  it('does not retain an old malicious verdict or invent clean when the only peer fails', () => {
    const payload = canonicalPayload('malicious', 'malicious');
    (payload.presentation as { cards: Array<{ id: string }> }).cards =
      (payload.presentation as { cards: Array<{ id: string }> }).cards.filter(card => card.id === 'abuse');
    applyPeerLookupResponse(payload, { ok: false, integrationId: 'abuse', status: 'error', errorKey: 'errorPeerTimeout' });
    expect(payload.threatLevel).toBe('unknown');
  });
  it('preserves actual VT evidence in a legacy history entry without a presentation', () => {
    const payload: Record<string, unknown> = { ok: true, ioc: '8.8.8.8', iocKind: 'ip',
      stats: { malicious: 5 }, threatLevel: 'malicious', threatLevelVt: 'malicious' };
    applyPeerLookupResponse(payload, { ok: true, integrationId: 'abuse', status: 'ok',
      data: { detail: { abuseipdb: { ok: true, score: 0 } }, signals: { score: 0, threatLevel: 'clean' } } });
    expect(payload.threatLevel).toBe('malicious');
  });
  it('replaces a previous error card after a successful retry', () => {
    const payload: Record<string, unknown> = { ok: true, ioc: '8.8.8.8', iocKind: 'ip' };
    applyPeerLookupResponse(payload, { ok: false, integrationId: 'abuse', status: 'error', errorKey: 'errorPeerTimeout', error: 'timeout' });
    applyPeerLookupResponse(payload, {
      ok: true, integrationId: 'abuse', status: 'ok',
      data: { detail: { abuseipdb: { ok: true, score: 0 } } },
    });
    expect(resolveAbuseDetail(payload)).toEqual({ ok: true, score: 0 });
    expect(payload.abuseipdb).toBeUndefined();
  });

  it('does not reuse a previous positive USOM match when the next lookup fails', () => {
    const payload: Record<string, unknown> = { ok: true, ioc: 'evil.example', iocKind: 'domain' };
    applyPeerLookupResponse(payload, {
      ok: true, integrationId: 'usom', status: 'ok',
      data: { detail: { usom: { ok: true, listed: true } } },
    });
    applyPeerLookupResponse(payload, { ok: false, integrationId: 'usom', status: 'error', errorKey: 'errorPeerTimeout' });
    expect(resolveUsomDetail(payload)).toMatchObject({ ok: false, listed: false, errorKey: 'errorPeerTimeout' });
    expect(payload.usom).toBeUndefined();
  });

  it('keeps Abuse detail on peerSlots without writing flat bags', () => {
    const payload: Record<string, unknown> = {
      ok: true,
      ioc: '8.8.8.8',
      iocKind: 'ip',
      threatLevel: 'clean',
      presentation: {
        ioc: '8.8.8.8',
        iocKind: 'ip',
        ok: true,
        cards: [{ id: 'vt', status: 'ok', detail: null }],
      },
    };

    applyPeerLookupResponse(payload, {
      ok: true,
      integrationId: 'abuse',
      status: 'ok',
      data: {
        detail: { abuseipdb: { ok: true, score: 12 } },
        signals: { score: 12, threatLevel: 'suspicious' },
      },
    });

    expect(resolveAbuseDetail(payload)).toMatchObject({ ok: true, score: 12 });
    expect((payload.peerSlots as Record<string, { status?: string }>).abuse?.status).toBe('ok');
    expect(payload.abuseipdb).toBeUndefined();
  });

  it('forwards USOM errorKey onto presentation/peerSlots (not flat)', () => {
    const payload: Record<string, unknown> = {
      ok: true,
      ioc: 'evil.com',
      iocKind: 'domain',
    };
    applyPeerLookupResponse(payload, {
      ok: false,
      integrationId: 'usom',
      status: 'error',
      error: 'timeout',
      errorKey: 'errorPeerTimeout',
    });
    expect(payload.usom).toBeUndefined();
    const cards = (payload.presentation as { cards: Array<{ id: string; errorKey?: string }> })
      .cards;
    expect(cards.find((c) => c.id === 'usom')?.errorKey).toBe('errorPeerTimeout');
    expect(
      (payload.peerSlots as Record<string, { errorKey?: string }>).usom?.errorKey,
    ).toBe('errorPeerTimeout');
    expect(resolveUsomDetail(payload)).toMatchObject({ ok: false, errorKey: 'errorPeerTimeout' });
  });
  it('clears the scan-level failure once a retried peer answers', () => {
    const payload: Record<string, unknown> = { ok: false, ioc: '8.8.8.8', iocKind: 'ip', error: 'x', errorKey: 'errorPeerTimeout',
      presentation: { ioc: '8.8.8.8', iocKind: 'ip', ok: false, errorKey: 'errorPeerTimeout',
        cards: [{ id: 'vt', status: 'error', detail: null }, { id: 'abuse', status: 'error', detail: null }] } };
    applyPeerLookupResponse(payload, { ok: true, integrationId: 'vt', status: 'ok',
      data: { detail: {}, signals: { threatLevel: 'clean' } } });
    expect(payload).toMatchObject({ ok: true, threatLevel: 'clean', presentation: { ok: true } });
    expect(payload.errorKey).toBeUndefined();
    expect((payload.presentation as { errorKey?: string }).errorKey).toBeUndefined();
  });
});
