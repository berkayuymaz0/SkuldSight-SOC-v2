// Detect extension-owned chip / panel nodes (ancestor-aware).

import { HOVER_CHIP_ATTR, OVERLAY_ATTR } from '@/content/state';

const OWN_UI_SELECTOR = [
  `[${OVERLAY_ATTR}="1"]`,
  `[${HOVER_CHIP_ATTR}="1"]`,
  '[data-vt-domain-panel="1"]',
].join(',');

/**
 * True when `node` is inside (or is) an extension decoration.
 * Uses `closest` so panel/chip descendants are skipped by MutationObserver.
 */
export function isInsideOwnVtDecoration(node: Node | null): boolean {
  if (!node) {
    return false;
  }
  // nodeType 1 = ELEMENT_NODE (avoid bare `Node` global in node test env).
  const el =
    node.nodeType === 1
      ? (node as Element)
      : node.parentElement;
  if (!el || typeof el.closest !== 'function') {
    return false;
  }
  return !!el.closest(OWN_UI_SELECTOR);
}
