// vtNewsReadMap prune: max entry cap, newest keys kept.

import { describe, expect, it } from 'vitest';

import { NEWS_READ_MAP_MAX_ENTRIES, pruneNewsReadMap } from './news';

describe('pruneNewsReadMap', () => {
  it('returns the same map when under the cap', () => {
    const map = { a: true, b: true };
    expect(pruneNewsReadMap(map, 500)).toBe(map);
  });

  it('keeps the newest insertion-order entries when over the cap', () => {
    const map: Record<string, boolean> = {};
    for (let i = 0; i < 10; i++) {
      map[`k${i}`] = true;
    }
    const pruned = pruneNewsReadMap(map, 3);
    expect(Object.keys(pruned)).toEqual(['k7', 'k8', 'k9']);
    expect(pruned).toEqual({ k7: true, k8: true, k9: true });
  });

  it('uses NEWS_READ_MAP_MAX_ENTRIES as the default cap', () => {
    const map: Record<string, boolean> = {};
    for (let i = 0; i < NEWS_READ_MAP_MAX_ENTRIES + 2; i++) {
      map[`n${i}`] = true;
    }
    const pruned = pruneNewsReadMap(map);
    expect(Object.keys(pruned)).toHaveLength(NEWS_READ_MAP_MAX_ENTRIES);
    expect(pruned[`n${NEWS_READ_MAP_MAX_ENTRIES + 1}`]).toBe(true);
    expect(pruned.n0).toBeUndefined();
  });
});
