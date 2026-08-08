// Content-script helpers: IoC range collect + text-node skip rules.

import { isInsideOwnVtDecoration } from '@/content/own-ui';

export { collectIocRanges } from '@/shared/page-ioc';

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
      'script,style,noscript,textarea,input,select,option,button,[contenteditable]:not([contenteditable="false"])',
    )
  ) {
    return true;
  }
  if (isInsideOwnVtDecoration(p)) {
    return true;
  }
  return false;
}
