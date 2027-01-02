// Refang normalizasyon birim testleri.

import { describe, expect, it } from 'vitest';
import { refangText, refangTextWithMap } from './normalize';

describe('refangText', () => {
  it('converts defanged URLs', () => {
    expect(refangText('hxxps://evil.com')).toBe('https://evil.com');
    expect(refangText('hxxp://evil.com')).toBe('http://evil.com');
  });

  it('converts defanged dots and at-signs', () => {
    expect(refangText('evil[.]com')).toBe('evil.com');
    expect(refangText('user[at]example.com')).toBe('user@example.com');
    expect(refangText('user(at)example.com')).toBe('user@example.com');
  });

  it('converts [dot], (dot), {.} and [:] defangs', () => {
    expect(refangText('evil[dot]com')).toBe('evil.com');
    expect(refangText('evil(DOT)com')).toBe('evil.com');
    expect(refangText('evil{.}com')).toBe('evil.com');
    expect(refangText('hxxp[:]//evil[.]com')).toBe('hxxp://evil.com');
  });

  it('leaves a bare [] untouched (not a defang)', () => {
    expect(refangText('items[] = []')).toBe('items[] = []');
  });

  it('preserves equal-length hxxp substitutions', () => {
    const input = 'hxxps://evil.com/x';
    expect(refangText(input).length).toBe(input.length);
  });
});

describe('refangTextWithMap', () => {
  it('maps defanged domain spans back to original indices', () => {
    const original = 'visit evil[.]com today';
    const map = refangTextWithMap(original);
    expect(map.text).toBe('visit evil.com today');
    const domainStart = map.text.indexOf('evil.com');
    const domainEnd = domainStart + 'evil.com'.length;
    expect(map.toOriginalRange(domainStart, domainEnd)).toEqual({
      start: original.indexOf('evil[.]com'),
      end: original.indexOf('evil[.]com') + 'evil[.]com'.length,
    });
  });
});
