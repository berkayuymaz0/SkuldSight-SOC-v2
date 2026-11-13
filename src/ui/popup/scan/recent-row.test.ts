import { describe, expect, it } from 'vitest';

import { recentPeerPresence, recentSeverityLevel } from './recent-row';

describe('recentSeverityLevel', () => {
  it('maps known levels and keeps missing or unknown verdicts neutral', () => {
    expect(recentSeverityLevel('malicious')).toBe('malicious');
    expect(recentSeverityLevel('suspicious')).toBe('suspicious');
    expect(recentSeverityLevel('neutral')).toBe('neutral');
    expect(recentSeverityLevel('clean')).toBe('clean');
    expect(recentSeverityLevel('')).toBe('neutral');
    expect(recentSeverityLevel('unknown')).toBe('neutral');
    expect(recentSeverityLevel(undefined)).toBe('neutral');
  });
});

describe('recentPeerPresence', () => {
  it('detects flat peer bags and VT fields', () => {
    expect(
      recentPeerPresence({
        stats: { malicious: 0 },
        abuseipdb: { ok: true },
        usom: { ok: true },
      }),
    ).toEqual({ vt: true, abuse: true, usom: true });
  });

  it('reads presentation cards and ignores disabled', () => {
    expect(
      recentPeerPresence({
        presentation: {
          ioc: '1.1.1.1',
          iocKind: 'ip',
          ok: true,
          cards: [
            { id: 'vt', status: 'ok', detail: {} },
            { id: 'abuse', status: 'disabled', detail: {} },
            { id: 'usom', status: 'skipped', detail: {} },
          ],
        },
      }),
    ).toEqual({ vt: true, abuse: false, usom: false });
  });

  it('treats vtUnavailable as VT presence for the stub chip path', () => {
    expect(recentPeerPresence({ vtUnavailable: true })).toEqual({
      vt: true,
      abuse: false,
      usom: false,
    });
  });
});
