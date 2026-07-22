import { describe, expect, it } from 'vitest';

import {
  getPeerSlot,
  peerSignals,
  resolveAbuseDetail,
  resolveUsomDetail,
  resolveVtDetails,
  resolveVtStats,
  resolveVtUiField,
} from './peer-slot-read';

describe('peer-slot-read', () => {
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

  it('falls back to flat vt details when slots absent', () => {
    expect(
      resolveVtDetails({ details: [{ id: 'detailAsn', value: 'AS13335' }] })?.[0]?.value,
    ).toBe('AS13335');
  });
});
