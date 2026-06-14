// Skorlama motoru birim testleri.

import { describe, expect, it } from 'vitest';

import { scoreIoc } from './engine';
import { DEFAULT_WEIGHTS } from './weights';

describe('scoring engine stub', () => {
  it('returns clean verdict with zero score', () => {
    const verdict = scoreIoc(
      { vt: { malicious: 0, suspicious: 0, harmless: 0, undetected: 0 } },
      DEFAULT_WEIGHTS,
    );
    expect(verdict).toEqual({ score: 0, level: 'clean', reasons: [] });
  });
});
