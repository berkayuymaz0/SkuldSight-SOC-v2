import { describe, expect, it } from 'vitest';

import {
  filterConnectedRoots,
  requeueUnprocessedRoots,
  shouldRescheduleAfterCapacityBail,
} from '@/content/observe-queue';

function el(connected: boolean): Element {
  return { isConnected: connected } as Element;
}

describe('filterConnectedRoots', () => {
  it('drops disconnected roots', () => {
    const a = el(true);
    const b = el(false);
    const c = el(true);
    expect(filterConnectedRoots([a, b, c])).toEqual([a, c]);
  });
});

describe('requeueUnprocessedRoots', () => {
  it('requeues connected roots from the break index onward', () => {
    const pending = new Set<Element>();
    const roots = [el(true), el(true), el(true), el(true)];
    const added = requeueUnprocessedRoots(pending, roots, 2);
    expect(added).toBe(2);
    expect(pending.has(roots[2]!)).toBe(true);
    expect(pending.has(roots[3]!)).toBe(true);
    expect(pending.has(roots[0]!)).toBe(false);
  });

  it('skips disconnected roots when requeuing', () => {
    const pending = new Set<Element>();
    const roots = [el(true), el(false), el(true)];
    expect(requeueUnprocessedRoots(pending, roots, 1)).toBe(1);
    expect(pending.has(roots[1]!)).toBe(false);
    expect(pending.has(roots[2]!)).toBe(true);
  });

  it('adds nothing when flush completed all roots', () => {
    const pending = new Set<Element>();
    const roots = [el(true)];
    expect(requeueUnprocessedRoots(pending, roots, 1)).toBe(0);
    expect(pending.size).toBe(0);
  });
});

describe('shouldRescheduleAfterCapacityBail', () => {
  it('does not spin when at capacity with zero progress', () => {
    expect(
      shouldRescheduleAfterCapacityBail({
        stopIndex: 0,
        scannedAny: false,
        stillAtCapacity: true,
      }),
    ).toBe(false);
  });

  it('reschedules when some roots were scanned before capacity', () => {
    expect(
      shouldRescheduleAfterCapacityBail({
        stopIndex: 2,
        scannedAny: true,
        stillAtCapacity: true,
      }),
    ).toBe(true);
  });

  it('reschedules when capacity cleared and work remains', () => {
    expect(
      shouldRescheduleAfterCapacityBail({
        stopIndex: 0,
        scannedAny: false,
        stillAtCapacity: false,
      }),
    ).toBe(true);
  });
});
