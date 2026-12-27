// Birleşik karar politikası: en yüksek seviye; "temiz" yalnız tam kapsamda.

import { describe, expect, it } from 'vitest';

import { aggregateThreatFromPeers, cleanVerdictBlocker } from './aggregate-threat';

const ok = (id: string, threatLevel: string, extra: Record<string, unknown> = {}) =>
  ({ id, status: 'ok', signals: { threatLevel, ...extra } });

describe('aggregateThreatFromPeers', () => {
  it('takes the highest level regardless of provider order', () => {
    const peers = [ok('vt', 'clean'), ok('abuse', 'suspicious', { score: 40 }), ok('otx', 'unknown')];
    const orders = [peers, [...peers].reverse(), [peers[1]!, peers[2]!, peers[0]!]];
    for (const order of orders) {
      expect(aggregateThreatFromPeers('ip', order)).toBe('suspicious');
    }
  });

  it('ignores providers that did not answer', () => {
    expect(aggregateThreatFromPeers('domain', [
      { id: 'usom', status: 'error', signals: { threatLevel: 'malicious' } },
      ok('vt', 'clean'),
    ])).toBe('clean');
  });

  it('does not call a result clean while a provider is still running', () => {
    const peers = [ok('urlscan', 'clean'), { id: 'vt', status: 'pending' }];
    expect(aggregateThreatFromPeers('domain', peers)).toBe('unknown');
    expect(cleanVerdictBlocker(peers)).toBe('pending');
  });

  it('does not call a result clean when VirusTotal failed', () => {
    const peers = [{ id: 'vt', status: 'error' }, ok('abuse', 'clean', { score: 0 })];
    expect(aggregateThreatFromPeers('ip', peers)).toBe('unknown');
    expect(cleanVerdictBlocker(peers)).toBe('vtFailed');
  });

  it('does not call a result clean when the VirusTotal key expired', () => {
    const peers = [
      { id: 'vt', status: 'disabled', errorKey: 'errorVtKeyExpired' }, ok('abuse', 'clean', { score: 0 }),
    ];
    expect(aggregateThreatFromPeers('ip', peers)).toBe('unknown');
    expect(cleanVerdictBlocker(peers)).toBe('vtExpired');
  });

  it('does not call a stopped scan clean', () => {
    const peers = [ok('vt', 'clean'), { id: 'usom', status: 'skipped', errorKey: 'errorPeerStopped' }];
    expect(aggregateThreatFromPeers('domain', peers)).toBe('unknown');
    expect(cleanVerdictBlocker(peers)).toBe('stopped');
  });

  it('shows hostile verdicts immediately — more providers can only raise them', () => {
    expect(aggregateThreatFromPeers('domain', [
      ok('usom', 'malicious', { listed: true }), { id: 'vt', status: 'pending' },
    ])).toBe('malicious');
    expect(aggregateThreatFromPeers('ip', [
      ok('abuse', 'suspicious', { score: 30 }), { id: 'vt', status: 'error' },
    ])).toBe('suspicious');
  });

  it('allows clean when VT is turned off, has no key, or other providers failed', () => {
    expect(aggregateThreatFromPeers('ip', [
      { id: 'vt', status: 'disabled' }, { id: 'usom', status: 'error' }, ok('abuse', 'clean', { score: 0 }),
    ])).toBe('clean');
    expect(aggregateThreatFromPeers('ip', [
      { id: 'vt', status: 'disabled', errorKey: 'errorVtNoKey' }, ok('abuse', 'clean', { score: 0 }),
    ])).toBe('clean');
  });
});
