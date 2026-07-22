// Footer links — presentation/peerSlots dual-read (no flat hydrate).

import { describe, expect, it } from 'vitest';

import { collectFootLinks } from './peer-footer';

describe('collectFootLinks', () => {
  it('resolves VT permalink from peerSlots.detail when flat permalink absent', () => {
    const links = collectFootLinks({
      ok: true,
      ioc: '1.1.1.1',
      iocKind: 'ip',
      peerSlots: {
        vt: {
          status: 'ok',
          detail: {
            permalink: 'https://www.virustotal.com/gui/ip-address/1.1.1.1',
          },
        },
      },
    });
    expect(links.some((l) => l.peer === 'vt')).toBe(true);
    expect(links.find((l) => l.peer === 'vt')?.href).toContain('virustotal.com');
  });

  it('resolves Abuse/USOM report links from peerSlots without flat bags', () => {
    const links = collectFootLinks({
      ok: true,
      ioc: '1.2.3.4',
      iocKind: 'ip',
      peerSlots: {
        abuse: {
          status: 'ok',
          detail: {
            abuseipdb: {
              ok: true,
              score: 40,
              abuseLink: 'https://www.abuseipdb.com/check/1.2.3.4',
            },
          },
        },
        usom: {
          status: 'ok',
          detail: {
            usom: { ok: true, listed: true, match: { id: 42 } },
          },
        },
      },
    });
    expect(links.some((l) => l.peer === 'abuse')).toBe(true);
    expect(links.some((l) => l.peer === 'usom')).toBe(true);
    expect(links.find((l) => l.peer === 'abuse')?.href).toContain('abuseipdb.com');
  });

  it('returns no VT link when permalink missing from both slot and flat', () => {
    const links = collectFootLinks({
      ok: true,
      ioc: '1.1.1.1',
      iocKind: 'ip',
      peerSlots: { vt: { status: 'ok', detail: { stats: { malicious: 0 } } } },
    });
    expect(links.some((l) => l.peer === 'vt')).toBe(false);
  });
});
