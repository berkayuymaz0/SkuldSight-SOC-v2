import { describe, expect, it } from 'vitest';

import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';
import { resolveAbuseDetail, resolveUsomDetail } from '@/shared/scan/peer-slot-read';
import { applyPeerLookupResponse } from './peer-lookup';

describe('applyPeerLookupResponse', () => {
  it('replaces a previous error card after a successful retry', () => {
    const payload: Record<string, unknown> = { ok: true, ioc: '8.8.8.8', iocKind: 'ip' };
    applyPeerLookupResponse(payload, { ok: false, integrationId: 'abuse', status: 'error', errorKey: 'errorPeerTimeout', error: 'timeout' });
    applyPeerLookupResponse(payload, {
      ok: true, integrationId: 'abuse', status: 'ok',
      data: { detail: { abuseipdb: { ok: true, score: 0 } } },
    });
    applyPresentationToFlatPayload(payload, payload.presentation as Parameters<typeof applyPresentationToFlatPayload>[1]);
    expect(resolveAbuseDetail(payload)).toEqual({ ok: true, score: 0 });
  });

  it('does not reuse a previous positive USOM match when the next lookup fails', () => {
    const payload: Record<string, unknown> = { ok: true, ioc: 'evil.example', iocKind: 'domain' };
    applyPeerLookupResponse(payload, {
      ok: true, integrationId: 'usom', status: 'ok',
      data: { detail: { usom: { ok: true, listed: true } } },
    });
    applyPeerLookupResponse(payload, { ok: false, integrationId: 'usom', status: 'error', errorKey: 'errorPeerTimeout' });
    applyPresentationToFlatPayload(payload, payload.presentation as Parameters<typeof applyPresentationToFlatPayload>[1]);
    expect(resolveUsomDetail(payload)).toMatchObject({ ok: false, listed: false, errorKey: 'errorPeerTimeout' });
  });

  it('keeps Abuse detail after presentation hydrate deletes flat bags', () => {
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

    applyPresentationToFlatPayload(
      payload,
      payload.presentation as Parameters<typeof applyPresentationToFlatPayload>[1],
    );

    expect(resolveAbuseDetail(payload)).toMatchObject({ ok: true, score: 12 });
    expect((payload.peerSlots as Record<string, { status?: string }>).abuse?.status).toBe('ok');
  });

  it('forwards USOM errorKey onto flat + presentation', () => {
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
    expect(payload.usom).toMatchObject({
      ok: false,
      errorKey: 'errorPeerTimeout',
    });
    const cards = (payload.presentation as { cards: Array<{ id: string; errorKey?: string }> })
      .cards;
    expect(cards.find((c) => c.id === 'usom')?.errorKey).toBe('errorPeerTimeout');
  });
});
