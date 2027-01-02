import { describe, expect, it } from 'vitest';

import { recentPeerIds, recentSeverityLevel } from './recent-row';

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

describe('recentPeerIds', () => {
  it('detects flat peer bags and VT fields', () => {
    expect(recentPeerIds({ stats: { malicious: 0 }, abuseipdb: { ok: true }, usom: { ok: true } })).toEqual([
      'vt',
      'abuse',
      'usom',
    ]);
  });

  it('names every source that took part and leaves out disabled ones', () => {
    const card = (id: string, status = 'ok') => ({ id, status, detail: {} });
    const cards = [card('otx'), card('threatfox'), card('urlscan'), card('vt'), card('abuse', 'disabled'), card('usom', 'skipped')];
    expect(recentPeerIds({ presentation: { ioc: 'a.example', iocKind: 'domain', ok: true, cards } }).sort()).toEqual([
      'otx',
      'threatfox',
      'urlscan',
      'vt',
    ]);
  });

  it('treats vtUnavailable as VT presence for the stub chip path', () => {
    expect(recentPeerIds({ vtUnavailable: true })).toEqual(['vt']);
  });
});
