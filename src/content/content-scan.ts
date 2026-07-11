// Content-script helpers: IoC range collect + text-node skip rules.

import { HOVER_CHIP_ATTR, OVERLAY_ATTR } from '@/content/state';

export { collectIocRanges } from '@/core/ioc/extract/collect-ranges';

/** Returns whether text node must be excluded from IoC scanning. */
export function shouldSkipTextNode(node: Text | null): boolean {
  if (!node || !node.parentElement) {
    return true;
  }
  if (!node.nodeValue || node.nodeValue.trim().length < 4) {
    return true;
  }
  const p = node.parentElement;
  if (
    p.closest(
      'script,style,noscript,textarea,input,select,option,button,[contenteditable="true"]',
    )
  ) {
    return true;
  }
  if (p.closest(`[${OVERLAY_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest(`[${HOVER_CHIP_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest('[data-vt-domain-panel="1"]')) {
    return true;
  }
  return false;
}
