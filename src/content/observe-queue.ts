// Pure helpers for mutation-root flush / re-queue (unit-testable).

/**
 * Keep only connected elements (drop detached pending roots).
 */
export function filterConnectedRoots(roots: readonly Element[]): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < roots.length; i++) {
    const el = roots[i];
    if (el && el.isConnected) {
      out.push(el);
    }
  }
  return out;
}

/**
 * Re-queue roots that were not fully processed in this flush.
 * Skips disconnected nodes. Returns how many roots were added back.
 */
export function requeueUnprocessedRoots(
  pending: Set<Element>,
  roots: readonly Element[],
  fromInclusive: number,
): number {
  let added = 0;
  const start = Math.max(0, fromInclusive);
  for (let i = start; i < roots.length; i++) {
    const el = roots[i];
    if (!el || !el.isConnected) {
      continue;
    }
    pending.add(el);
    added += 1;
  }
  return added;
}

/**
 * Whether to reschedule after a capacity bail.
 * Never spin when we made zero progress at full budget (onscreen marks fill MAX_MARKS).
 */
export function shouldRescheduleAfterCapacityBail(opts: {
  /** Index where the loop stopped (capacity or end). */
  stopIndex: number;
  /** True when at least one connected root was scanned this flush. */
  scannedAny: boolean;
  /** True when canAcceptMoreMarksNow() is still false after reclaim. */
  stillAtCapacity: boolean;
}): boolean {
  if (!opts.stillAtCapacity) {
    return opts.stopIndex >= 0;
  }
  // At capacity with no scan progress → wait for scroll reclaim; do not spin.
  if (!opts.scannedAny && opts.stopIndex === 0) {
    return false;
  }
  return true;
}
