import { describe, expect, it } from 'vitest';

import { computePanelPosition } from '@/content/panel/position';

describe('computePanelPosition', () => {
  const viewport = { width: 800, height: 600 };

  it('places the panel below the anchor when there is room', () => {
    const pos = computePanelPosition({
      anchor: { left: 100, top: 100, right: 140, bottom: 120 },
      panel: { width: 248, height: 160 },
      viewport,
    });
    expect(pos.left).toBe(100);
    expect(pos.top).toBe(126);
  });

  it('flips above when the panel would overflow the bottom edge', () => {
    const pos = computePanelPosition({
      anchor: { left: 100, top: 500, right: 140, bottom: 520 },
      panel: { width: 248, height: 160 },
      viewport,
    });
    expect(pos.top).toBe(500 - 160 - 6);
  });

  it('clamps horizontally when the panel would overflow the right edge', () => {
    const pos = computePanelPosition({
      anchor: { left: 700, top: 100, right: 740, bottom: 120 },
      panel: { width: 248, height: 120 },
      viewport,
    });
    expect(pos.left).toBe(800 - 248 - 8);
  });

  it('clamps to the left pad when the anchor is near the left edge', () => {
    const pos = computePanelPosition({
      anchor: { left: -20, top: 100, right: 20, bottom: 120 },
      panel: { width: 248, height: 120 },
      viewport,
    });
    expect(pos.left).toBe(8);
  });

  it('clamps vertically inside tiny viewports', () => {
    const pos = computePanelPosition({
      anchor: { left: 10, top: 10, right: 40, bottom: 30 },
      panel: { width: 200, height: 500 },
      viewport: { width: 400, height: 400 },
    });
    expect(pos.top).toBeGreaterThanOrEqual(8);
    expect(pos.top + 500).toBeLessThanOrEqual(400 - 8 + 500); // may still overflow height
    expect(pos.top).toBe(8);
  });
});
