// IoC aralık çakışma yardımcıları — sorted occupied + O(log k) overlap.

export type TextInterval = { start: number; end: number };

export function rangesOverlap(a: TextInterval, b: TextInterval): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * First index where occupied[i].start >= start (lower-bound).
 * `occupied` must be sorted ascending by `start`.
 */
function lowerBoundByStart(occupied: ReadonlyArray<TextInterval>, start: number): number {
  let lo = 0;
  let hi = occupied.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (occupied[mid]!.start < start) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * True when `range` overlaps any interval in `occupied`.
 * Requires `occupied` sorted by `start` and non-overlapping (as maintained by
 * {@link insertOccupiedSorted}) — then only O(1) neighbors after O(log k) search.
 */
export function overlapsAny(
  range: TextInterval,
  occupied: ReadonlyArray<TextInterval>,
): boolean {
  if (occupied.length === 0) {
    return false;
  }
  const i = lowerBoundByStart(occupied, range.start);
  if (i < occupied.length && rangesOverlap(range, occupied[i]!)) {
    return true;
  }
  if (i > 0 && rangesOverlap(range, occupied[i - 1]!)) {
    return true;
  }
  return false;
}

/**
 * Insert `range` into `occupied` keeping sort by `start` (binary search + splice).
 * Caller should ensure no overlap (via {@link overlapsAny}) before insert.
 */
export function insertOccupiedSorted(
  occupied: TextInterval[],
  range: TextInterval,
): void {
  const i = lowerBoundByStart(occupied, range.start);
  occupied.splice(i, 0, range);
}
