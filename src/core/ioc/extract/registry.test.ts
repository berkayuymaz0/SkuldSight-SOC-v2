// Registry birim testleri — extractor sırası ve ön filtre.

import { describe, expect, it } from 'vitest';
import { DEFAULT_EXTRACTORS, textMayContainIoc } from './registry';

describe('DEFAULT_EXTRACTORS', () => {
  it('is sorted by ascending priority when iterated from registry order', () => {
    const priorities = DEFAULT_EXTRACTORS.map((e) => e.priority);
    expect(priorities).toEqual([10, 20, 30, 40, 50]);
  });

  it('marks email as non-scannable', () => {
    expect(DEFAULT_EXTRACTORS.find((e) => e.kind === 'email')?.scannable).toBe(false);
  });
});

describe('textMayContainIoc', () => {
  it('detects URLs, domains, IPs, hashes, and emails', () => {
    expect(textMayContainIoc('https://example.com')).toBe(true);
    expect(textMayContainIoc('example.com')).toBe(true);
    expect(textMayContainIoc('8.8.8.8')).toBe(true);
    expect(textMayContainIoc('d41d8cd98f00b204e9800998ecf8427e')).toBe(true);
    expect(textMayContainIoc('user@example.com')).toBe(true);
  });

  it('detects defanged domains so collectIocRanges can run', () => {
    expect(textMayContainIoc('evil[.]com')).toBe(true);
    expect(textMayContainIoc('visit evil(.)com today')).toBe(true);
  });

  it('rejects plain text without IoC signals', () => {
    expect(textMayContainIoc('hello world')).toBe(false);
  });
});
