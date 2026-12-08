// rangesOverlap / overlapsAny / insertOccupiedSorted — half-open [start,end) semantics.

import { describe, expect, it } from 'vitest';

import {
  insertOccupiedSorted,
  overlapsAny,
  rangesOverlap,
} from '@/core/ioc/text/ranges';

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

  it('returns true when any occupied range overlaps (sorted)', () => {
    const occupied = [
      { start: 0, end: 2 },
      { start: 10, end: 15 },
      { start: 20, end: 25 },
    ];
    expect(overlapsAny({ start: 12, end: 13 }, occupied)).toBe(true);
  });

  it('returns false when no occupied range overlaps (sorted)', () => {
    const occupied = [
      { start: 0, end: 2 },
      { start: 10, end: 15 },
    ];
    expect(overlapsAny({ start: 3, end: 9 }, occupied)).toBe(false);
  });

  it('detects overlap with the predecessor of the insertion point', () => {
    const occupied = [
      { start: 0, end: 5 },
      { start: 100, end: 105 },
    ];
    expect(overlapsAny({ start: 1, end: 2 }, occupied)).toBe(true);
    expect(overlapsAny({ start: 4, end: 6 }, occupied)).toBe(true);
  });

  it('detects overlap that spans a long predecessor end', () => {
    const occupied = [
      { start: 0, end: 50 },
      { start: 60, end: 70 },
    ];
    expect(overlapsAny({ start: 40, end: 45 }, occupied)).toBe(true);
    expect(overlapsAny({ start: 50, end: 55 }, occupied)).toBe(false);
  });
});

describe('insertOccupiedSorted', () => {
  it('keeps intervals sorted by start', () => {
    const occupied: Array<{ start: number; end: number }> = [];
    insertOccupiedSorted(occupied, { start: 20, end: 25 });
    insertOccupiedSorted(occupied, { start: 0, end: 2 });
    insertOccupiedSorted(occupied, { start: 10, end: 15 });
    expect(occupied).toEqual([
      { start: 0, end: 2 },
      { start: 10, end: 15 },
      { start: 20, end: 25 },
    ]);
  });

  it('pairs with overlapsAny for collect-style claim loop', () => {
    const occupied: Array<{ start: number; end: number }> = [];
    const claims = [
      { start: 10, end: 15 },
      { start: 0, end: 5 },
      { start: 12, end: 14 },
      { start: 20, end: 22 },
    ];
    const accepted: typeof claims = [];
    for (const c of claims) {
      if (overlapsAny(c, occupied)) {
        continue;
      }
      insertOccupiedSorted(occupied, c);
      accepted.push(c);
    }
    expect(accepted).toEqual([
      { start: 10, end: 15 },
      { start: 0, end: 5 },
      { start: 20, end: 22 },
    ]);
    expect(occupied).toEqual([
      { start: 0, end: 5 },
      { start: 10, end: 15 },
      { start: 20, end: 22 },
    ]);
  });
});
