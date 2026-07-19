import { describe, expect, it } from 'vitest';

import {
  normalizeUiThreatLevel,
  vtSeverityToUiLevel,
} from './render-context-shared';

describe('normalizeUiThreatLevel', () => {
  it('keeps known levels', () => {
    expect(normalizeUiThreatLevel('malicious')).toBe('malicious');
    expect(normalizeUiThreatLevel('suspicious')).toBe('suspicious');
    expect(normalizeUiThreatLevel('clean')).toBe('clean');
    expect(normalizeUiThreatLevel('neutral')).toBe('neutral');
  });

  it('maps unknown / empty to neutral', () => {
    expect(normalizeUiThreatLevel('unknown')).toBe('neutral');
    expect(normalizeUiThreatLevel('')).toBe('neutral');
    expect(normalizeUiThreatLevel(undefined)).toBe('neutral');
    expect(normalizeUiThreatLevel('SEVERITY_HIGH')).toBe('neutral');
  });
});

describe('vtSeverityToUiLevel', () => {
  it('maps VT severity codes', () => {
    expect(vtSeverityToUiLevel('SEVERITY_HIGH')).toBe('malicious');
    expect(vtSeverityToUiLevel('MEDIUM')).toBe('suspicious');
    expect(vtSeverityToUiLevel('LOW')).toBe('clean');
    expect(vtSeverityToUiLevel('NONE')).toBe('clean');
    expect(vtSeverityToUiLevel('UNKNOWN')).toBe('neutral');
  });
});
