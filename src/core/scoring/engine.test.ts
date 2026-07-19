// Skorlama motoru birim testleri (stub).

import { describe, expect, it } from 'vitest';

import { scoreIoc } from './engine';
import { DEFAULT_WEIGHTS } from './weights';

describe('scoring engine stub', () => {
  it('returns clean verdict with zero score for empty signals', () => {
    const verdict = scoreIoc(
      { vt: { malicious: 0, suspicious: 0, harmless: 0, undetected: 0 } },
      DEFAULT_WEIGHTS,
    );
    expect(verdict).toEqual({ score: 0, level: 'clean', reasons: [] });
  });

  it('returns clean verdict even when VT/Abuse/USOM signals look malicious', () => {
    const verdict = scoreIoc({
      vt: { malicious: 12, suspicious: 3, harmless: 0, undetected: 50, threatLevel: 'malicious' },
      abuse: { ok: true, score: 90, totalReports: 10, threatLevel: 'malicious' },
      usom: { ok: true, listed: true, criticality: 1, threatLevel: 'malicious' },
    });
    expect(verdict).toEqual({ score: 0, level: 'clean', reasons: [] });
  });
});
