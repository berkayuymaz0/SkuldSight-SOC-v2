/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest';

import { applyPanelScale, panelScaleFromPointer } from '@/content/panel/scale';
import {
  CONTENT_PANEL_SCALE_DEFAULT,
  CONTENT_PANEL_SCALE_MAX,
  CONTENT_PANEL_SCALE_MIN,
  normalizeContentPanelScale,
} from '@/shared/content-panel-scale';

describe('content panel scale', () => {
  it('normalizes persisted values and clamps unsafe sizes', () => {
    expect(normalizeContentPanelScale(undefined)).toBe(CONTENT_PANEL_SCALE_DEFAULT);
    expect(normalizeContentPanelScale(Number.NaN)).toBe(CONTENT_PANEL_SCALE_DEFAULT);
    expect(normalizeContentPanelScale(0.2)).toBe(CONTENT_PANEL_SCALE_MIN);
    expect(normalizeContentPanelScale(4)).toBe(CONTENT_PANEL_SCALE_MAX);
    expect(normalizeContentPanelScale(1.236)).toBe(1.24);
  });

  it('projects pointer movement to one proportional scale', () => {
    const start = {
      pointerX: 100,
      pointerY: 100,
      renderedWidth: 300,
      renderedHeight: 200,
      scale: 1,
    };
    const grown = panelScaleFromPointer(start, 160, 140);
    const shrunk = panelScaleFromPointer(start, 40, 60);

    expect(grown).toBeGreaterThan(1);
    expect(shrunk).toBeLessThan(1);
  });

  it('applies the same CSS scale to the whole panel', () => {
    const panel = document.createElement('div');
    expect(applyPanelScale(panel, 1.5)).toBe(1.5);
    expect(panel.style.getPropertyValue('--vt-panel-scale')).toBe('1.5');
    expect(panel.dataset.vtPanelScale).toBe('1.5');
  });
});
