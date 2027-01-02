import { describe, expect, it } from 'vitest';

import { parseScanInput } from './input-lines';

describe('parseScanInput', () => {
  it.each([
    ['192.0.2.1, 192.0.2.2;example.com', ['192.0.2.1', '192.0.2.2', 'example.com']],
    ['evil[.]com 8.8.8.8', ['evil[.]com', '8.8.8.8']],
    ['http://evil.com/x,http://bad.com/y', ['http://evil.com/x', 'http://bad.com/y']],
    ['8.8.8.8,', ['8.8.8.8']],
  ])('splits %s', (raw, lines) => {
    expect(parseScanInput(raw).lines).toEqual(lines);
  });

  it.each(['https://evil.com/x?ids=1,2,3', 'https://evil.com/x,bad.com', 'seen on 8.8.8.8 today'])(
    'keeps %s whole',
    (raw) => {
      expect(parseScanInput(raw).lines).toEqual([raw]);
    },
  );

  it('drops repeats, treating defanged and upper-case forms as the same IoC', () => {
    expect(parseScanInput('evil.com\nevil[.]com\n\nEVIL.com\nother.com')).toEqual({
      lines: ['evil.com', 'other.com'],
      duplicates: 2,
    });
  });
});
