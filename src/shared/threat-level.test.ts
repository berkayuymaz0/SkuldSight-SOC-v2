import { describe, expect, it } from 'vitest';
import { abuseThreatFromScore, combineIpThreatLevel, combineThreatLevels, vtThreatFromStats } from './threat-level';

describe('shared provider verdicts', () => {
  it.each([null, undefined, NaN, Infinity, -1, 101, '0', false])('does not turn invalid Abuse score %s into clean', score => {
    expect(abuseThreatFromScore(score)).toBe('unknown');
    expect(combineIpThreatLevel('unknown', score)).toBe('unknown');
  });
  it.each([[0, 'clean'], [24, 'clean'], [25, 'suspicious'], [49, 'suspicious'], [50, 'suspicious'],
    [74, 'suspicious'], [75, 'malicious'], [100, 'malicious']])(
    'grades valid Abuse score %s', (score, level) => expect(abuseThreatFromScore(score)).toBe(level),
  );
  it.each([
    [{ malicious: 1, undetected: 93 }, 'suspicious'],
    [{ malicious: 2, undetected: 92 }, 'suspicious'],
    [{ malicious: 3, undetected: 91 }, 'malicious'],
    [{ suspicious: 1, undetected: 93 }, 'suspicious'],
    [{ undetected: 94 }, 'clean'],
    [{}, 'unknown'],
  ] as const)('grades VT stats %j as %s (1–2 engines are not malicious)', (stats, level) => {
    expect(vtThreatFromStats(stats)).toBe(level);
  });
  it('preserves unknown unless another provider supplies an explicit verdict', () => {
    expect(combineThreatLevels('unknown', undefined)).toBe('unknown');
    expect(combineThreatLevels('unknown', 'clean')).toBe('clean');
    expect(combineIpThreatLevel(undefined, undefined)).toBe('unknown');
    expect(combineIpThreatLevel('malicious', null)).toBe('malicious');
    expect(combineIpThreatLevel('unknown', 0)).toBe('clean');
  });
});
