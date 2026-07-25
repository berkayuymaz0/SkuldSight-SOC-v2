// rangesOverlap / overlapsAny — half-open [start,end) interval overlap semantics.

import { describe, expect, it } from 'vitest';

import { overlapsAny, rangesOverlap } from '@/core/ioc/text/ranges';

describe('rangesOverlap', () => {
  it('reports overlap when ranges intersect', () => {
    expect(rangesOverlap({ start: 0, end: 5 }, { start: 3, end: 8 })).toBe(true);
    expect(rangesOverlap({ start: 3, end: 8 }, { start: 0, end: 5 })).toBe(true);
  });

  it('reports overlap when one range fully contains the other', () => {
    expect(rangesOverlap({ start: 0, end: 10 }, { start: 3, end: 5 })).toBe(true);
  });

  it('treats adjacent (touching) ranges as non-overlapping (half-open interval)', () => {
    expect(rangesOverlap({ start: 0, end: 5 }, { start: 5, end: 10 })).toBe(false);
    expect(rangesOverlap({ start: 5, end: 10 }, { start: 0, end: 5 })).toBe(false);
  });

  it('reports no overlap for disjoint ranges', () => {
    expect(rangesOverlap({ start: 0, end: 3 }, { start: 10, end: 15 })).toBe(false);
  });

  it('treats identical ranges as overlapping', () => {
    expect(rangesOverlap({ start: 2, end: 6 }, { start: 2, end: 6 })).toBe(true);
  });

  it('treats a zero-length range as a point that can overlap a containing range', () => {
    expect(rangesOverlap({ start: 3, end: 3 }, { start: 0, end: 10 })).toBe(true);
  });

  it('treats two zero-length ranges at the same point as never overlapping', () => {
    // start < end is false for both sides when start === end, so a point never overlaps itself.
    expect(rangesOverlap({ start: 3, end: 3 }, { start: 3, end: 3 })).toBe(false);
  });
});

describe('overlapsAny', () => {
  it('returns false for an empty occupied list', () => {
    expect(overlapsAny({ start: 0, end: 5 }, [])).toBe(false);
  });

  it('returns true when any occupied range overlaps', () => {
    const occupied = [
      { start: 0, end: 2 },
      { start: 10, end: 15 },
      { start: 20, end: 25 },
    ];
    expect(overlapsAny({ start: 12, end: 13 }, occupied)).toBe(true);
  });

  it('returns false when no occupied range overlaps', () => {
    const occupied = [
      { start: 0, end: 2 },
      { start: 10, end: 15 },
    ];
    expect(overlapsAny({ start: 3, end: 9 }, occupied)).toBe(false);
  });

  it('returns true when any occupied range overlaps', () => {
    const occupied = [
      { start: 0, end: 5 },
      { start: 100, end: 105 },
    ];
    expect(overlapsAny({ start: 1, end: 2 }, occupied)).toBe(true);
  });
});
