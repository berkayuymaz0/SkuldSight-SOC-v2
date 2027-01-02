import { describe, expect, it } from 'vitest';

import {
  DEFAULT_CONTENT_IOC_KINDS,
  isContentIocKindEnabled,
  normalizeContentIocChipMode,
  normalizeContentIocDensity,
  normalizeContentIocKinds,
} from './prefs';

describe('normalizeContentIocKinds', () => {
  it('defaults to all enabled', () => {
    expect(normalizeContentIocKinds(undefined)).toEqual(DEFAULT_CONTENT_IOC_KINDS);
  });

  it('merges partial overrides', () => {
    expect(normalizeContentIocKinds({ ip: false, url: false })).toEqual({
      ip: false,
      domain: true,
      url: false,
      file: true,
      cve: true,
    });
  });
});

describe('normalizeContentIocDensity', () => {
  it('accepts subtle/strong and defaults to normal', () => {
    expect(normalizeContentIocDensity('subtle')).toBe('subtle');
    expect(normalizeContentIocDensity('strong')).toBe('strong');
    expect(normalizeContentIocDensity('nope')).toBe('normal');
  });
});

describe('normalizeContentIocChipMode', () => {
  it('accepts off and defaults to hover', () => {
    expect(normalizeContentIocChipMode('off')).toBe('off');
    expect(normalizeContentIocChipMode(undefined)).toBe('hover');
  });
});

describe('isContentIocKindEnabled', () => {
  it('reads kind flags', () => {
    const kinds = normalizeContentIocKinds({ domain: false });
    expect(isContentIocKindEnabled(kinds, 'ip')).toBe(true);
    expect(isContentIocKindEnabled(kinds, 'domain')).toBe(false);
  });
});
