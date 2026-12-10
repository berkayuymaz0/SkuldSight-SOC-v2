import { describe, expect, it } from 'vitest';

import {
  getPeerSlot,
  isVtUnavailable,
  peerSignals,
  resolveAbuseDetail,
  resolveUsomDetail,
  resolveVtDetails,
  resolveVtStats,
  resolveVtUiField,
} from './peer-slot-read';

describe('peer-slot-read', () => {
  it.each(['pending', 'error', 'disabled', 'skipped'])('hides stale VT stats/hero for a %s peer', status => {
    const payload = { stats: { malicious: 8 }, hero: { subtitle: 'Old result' },
      peerSlots: { vt: { status, detail: { stats: { malicious: 8 } } } } };
    expect(resolveVtStats(payload)).toBeUndefined();
    expect(resolveVtUiField(payload, 'hero')).toBeUndefined();
  });

  it('does not let stale positive detail override a provider error', () => {
    expect(resolveAbuseDetail({ peerSlots: { abuse: {
      status: 'error', errorKey: 'errorPeerTimeout', detail: { abuseipdb: { ok: true, score: 99 } },
    } } })).toMatchObject({ ok: false, errorKey: 'errorPeerTimeout' });
    expect(resolveUsomDetail({ peerSlots: { usom: {
      status: 'error', errorKey: 'errorPeerTimeout', detail: { usom: { ok: true, listed: true } },
    } } })).toMatchObject({ ok: false, errorKey: 'errorPeerTimeout' });
  });

  it('prefers peerSlots detail over flat abuseipdb', () => {
    const payload = {
      abuseipdb: { ok: true, score: 1 },
      peerSlots: {
        abuse: {
          status: 'ok',
          signals: { score: 88, threatLevel: 'malicious' },
          detail: { abuseipdb: { ok: true, score: 88, totalReports: 3 } },
        },
      },
    };
    expect(resolveAbuseDetail(payload)?.score).toBe(88);
    expect(peerSignals(payload, 'abuse')?.score).toBe(88);
  });

  it('falls back to flat when slots missing', () => {
    expect(resolveAbuseDetail({ abuseipdb: { ok: true, score: 12 } })?.score).toBe(12);
    expect(resolveUsomDetail({ usom: { ok: true, listed: false } })?.listed).toBe(false);
    expect(resolveVtStats({ stats: { malicious: 2 } })?.malicious).toBe(2);
  });

  it('ignores stale flat usom/abuse while peer slot is pending', () => {
    expect(
      resolveUsomDetail({
        usom: { ok: false, errorKey: 'errorPeerTimeout', error: 'Peer lookup timed out' },
        peerSlots: { usom: { status: 'pending' } },
        pendingPeers: ['usom'],
      }),
    ).toBeUndefined();
    expect(
      resolveAbuseDetail({
        abuseipdb: { ok: false, errorKey: 'errorPeerTimeout' },
        peerSlots: { abuse: { status: 'pending' } },
        pendingPeers: ['abuse'],
      }),
    ).toBeUndefined();
  });

  it('ignores stale flat usom when listed only in pendingPeers', () => {
    expect(
      resolveUsomDetail({
        usom: { ok: false, errorKey: 'errorPeerTimeout' },
        pendingPeers: ['usom'],
      }),
    ).toBeUndefined();
  });

  it('ignores stale flat abuse via isPeerPending (pendingPeers only)', () => {
    expect(
      resolveAbuseDetail({
        abuseipdb: { ok: false, errorKey: 'errorPeerTimeout' },
        pendingPeers: ['abuse'],
      }),
    ).toBeUndefined();
  });

  it('ignores flat usom while asyncPeersPending legacy flag is set', () => {
    expect(
      resolveUsomDetail({
        usom: { ok: false, errorKey: 'errorPeerTimeout' },
        asyncPeersPending: true,
      }),
    ).toBeUndefined();
  });

  it('ignores flat abuse while asyncPeersPending legacy flag is set', () => {
    expect(
      resolveAbuseDetail({
        abuseipdb: { ok: false, errorKey: 'errorPeerTimeout' },
        asyncPeersPending: true,
      }),
    ).toBeUndefined();
  });

  it('reads presentation.cards when peerSlots absent', () => {
    const payload = {
      presentation: {
        ioc: '1.1.1.1',
        iocKind: 'ip',
        ok: true,
        cards: [
          {
            id: 'usom',
            status: 'ok',
            signals: { listed: true, threatLevel: 'malicious' },
            detail: { usom: { ok: true, listed: true } },
          },
        ],
      },
    };
    expect(getPeerSlot(payload, 'usom')?.status).toBe('ok');
    expect(resolveUsomDetail(payload)?.listed).toBe(true);
  });

  it('resolves vt stats from slot detail', () => {
    const payload = {
      stats: { malicious: 0 },
      peerSlots: {
        vt: {
          status: 'ok',
          detail: { stats: { malicious: 5, suspicious: 1 } },
        },
      },
    };
    expect(resolveVtStats(payload)?.malicious).toBe(5);
  });

  it('resolves vt details/hero from slot detail without flat hydrate', () => {
    const payload = {
      peerSlots: {
        vt: {
          status: 'ok',
          detail: {
            details: [{ id: 'detailCountry', value: 'US' }],
            hero: { subtitle: 'Cloudflare', iocDisplay: '1.1.1.1' },
            permalink: 'https://www.virustotal.com/gui/ip-address/1.1.1.1',
          },
        },
      },
    };
    expect(resolveVtDetails(payload)?.[0]?.id).toBe('detailCountry');
    expect(resolveVtUiField<{ subtitle?: string }>(payload, 'hero')?.subtitle).toBe('Cloudflare');
    expect(resolveVtUiField<string>(payload, 'permalink')).toContain('virustotal.com');
    expect(payload).not.toHaveProperty('details');
  });

  it('merges slot errorKey/errorVars onto detail bag when detail omits them', () => {
    expect(
      resolveUsomDetail({
        peerSlots: {
          usom: {
            status: 'error',
            errorKey: 'errorPeerTimeout',
            errorVars: { seconds: 45 },
            detail: { usom: { ok: false, listed: false, error: 'Peer lookup timed out' } },
          },
        },
      }),
    ).toMatchObject({
      ok: false,
      errorKey: 'errorPeerTimeout',
      errorVars: { seconds: 45 },
    });
  });

  it('falls back to flat vt details when slots absent', () => {
    expect(
      resolveVtDetails({ details: [{ id: 'detailAsn', value: 'AS13335' }] })?.[0]?.value,
    ).toBe('AS13335');
  });

  it('isVtUnavailable prefers disabled slot over flat flag', () => {
    expect(isVtUnavailable({ peerSlots: { vt: { status: 'disabled' } } })).toBe(true);
    expect(isVtUnavailable({ peerSlots: { vt: { status: 'ok' } }, vtUnavailable: true })).toBe(
      false,
    );
    expect(isVtUnavailable({ vtUnavailable: true })).toBe(true);
    expect(isVtUnavailable({ peerSlots: { vt: { status: 'ok' } } })).toBe(false);
  });
});
