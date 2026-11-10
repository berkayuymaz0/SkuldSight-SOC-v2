/**
 * @vitest-environment happy-dom
 */
// Footer / detail report links — presentation/peerSlots dual-read (no flat hydrate).

import { describe, expect, it } from 'vitest';

import { collectFootLinks, syncSelectedPeerReportLink } from './peer-footer';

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

describe('syncSelectedPeerReportLink', () => {
  it('renders only the selected peer report link into the host', () => {
    const host = document.createElement('div');
    const payload = {
      ok: true,
      ioc: '1.2.3.4',
      iocKind: 'ip' as const,
      peerSlots: {
        vt: {
          status: 'ok' as const,
          detail: {
            permalink: 'https://www.virustotal.com/gui/ip-address/1.2.3.4',
          },
        },
        abuse: {
          status: 'ok' as const,
          detail: {
            abuseipdb: {
              ok: true,
              score: 40,
              abuseLink: 'https://www.abuseipdb.com/check/1.2.3.4',
            },
          },
        },
      },
    };
    syncSelectedPeerReportLink(payload, 'abuse', host);
    expect(host.hidden).toBe(false);
    expect(host.querySelectorAll('a')).toHaveLength(1);
    expect(host.querySelector('a')?.href).toContain('abuseipdb.com');
  });

  it('hides host when selected peer has no report link', () => {
    const host = document.createElement('div');
    syncSelectedPeerReportLink(
      {
        ok: true,
        ioc: '1.1.1.1',
        iocKind: 'ip',
        peerSlots: { vt: { status: 'ok', detail: { stats: { malicious: 0 } } } },
      },
      'vt',
      host,
    );
    expect(host.hidden).toBe(true);
    expect(host.querySelectorAll('a')).toHaveLength(0);
  });
});
