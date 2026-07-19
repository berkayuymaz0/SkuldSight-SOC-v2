// IoC aralık çakışma yardımcıları.

export function rangesOverlap(
  a: { start: number; end: number },
  b: { start: number; end: number },
): boolean {
  return a.start < b.end && b.start < a.end;
}

export function overlapsAny(
  range: { start: number; end: number },
  occupied: Array<{ start: number; end: number }>,
): boolean {
  for (let i = 0; i < occupied.length; i++) {
    if (rangesOverlap(range, occupied[i]!)) {
      return true;
    }
  }
  return false;
}
