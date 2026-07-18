/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it } from 'vitest';

import { HOVER_CHIP_ATTR, OVERLAY_ATTR } from '@/content/state';
import { isInsideOwnVtDecoration } from '@/content/own-ui';

describe('isInsideOwnVtDecoration', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('returns false for null and ordinary page nodes', () => {
    expect(isInsideOwnVtDecoration(null)).toBe(false);
    const p = document.createElement('p');
    p.textContent = 'hello';
    document.body.appendChild(p);
    expect(isInsideOwnVtDecoration(p)).toBe(false);
    expect(isInsideOwnVtDecoration(p.firstChild)).toBe(false);
  });

  it('detects chip / panel / overlay and their descendants', () => {
    const panel = document.createElement('div');
    panel.setAttribute('data-vt-domain-panel', '1');
    const child = document.createElement('button');
    child.textContent = 'Copy';
    panel.appendChild(child);
    document.body.appendChild(panel);

    expect(isInsideOwnVtDecoration(panel)).toBe(true);
    expect(isInsideOwnVtDecoration(child)).toBe(true);
    expect(isInsideOwnVtDecoration(child.firstChild)).toBe(true);

    const chip = document.createElement('button');
    chip.setAttribute(HOVER_CHIP_ATTR, '1');
    document.body.appendChild(chip);
    expect(isInsideOwnVtDecoration(chip)).toBe(true);

    const overlay = document.createElement('div');
    overlay.setAttribute(OVERLAY_ATTR, '1');
    document.body.appendChild(overlay);
    expect(isInsideOwnVtDecoration(overlay)).toBe(true);
  });
});
