import { describe, expect, it } from 'vitest';
import { abuseThreatFromScore, combineIpThreatLevel, combineThreatLevels } from './threat-level';

describe('shared provider verdicts', () => {
  it.each([null, undefined, NaN, Infinity, -1, 101, '0', false])('does not turn invalid Abuse score %s into clean', score => {
    expect(abuseThreatFromScore(score)).toBe('unknown');
    expect(combineIpThreatLevel('unknown', score)).toBe('unknown');
  });
  it.each([[0, 'clean'], [49, 'clean'], [50, 'suspicious'], [74, 'suspicious'], [75, 'malicious'], [100, 'malicious']])(
    'preserves the policy for valid score %s', (score, level) => expect(abuseThreatFromScore(score)).toBe(level),
  );
  it('preserves unknown unless another provider supplies an explicit verdict', () => {
    expect(combineThreatLevels('unknown', undefined)).toBe('unknown');
    expect(combineThreatLevels('unknown', 'clean')).toBe('clean');
    expect(combineIpThreatLevel(undefined, undefined)).toBe('unknown');
    expect(combineIpThreatLevel('malicious', null)).toBe('malicious');
    expect(combineIpThreatLevel('unknown', 0)).toBe('clean');
  });
});
