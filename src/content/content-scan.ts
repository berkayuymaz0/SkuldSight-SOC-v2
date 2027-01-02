// Content-script helpers: IoC range collect + text-node skip rules.

import { isInsideOwnVtDecoration } from '@/content/own-ui';

export { collectIocRanges } from '@/shared/page-ioc';

/** Text under these elements is code, user input or our own UI, never page content. */
export function isSkippedTextParent(parent: Element): boolean {
  return (
    !!parent.closest(
      'script,style,noscript,textarea,input,select,option,button,[contenteditable]:not([contenteditable="false"])',
    ) || isInsideOwnVtDecoration(parent)
  );
}

/** Returns whether text node must be excluded from IoC scanning. */
export function shouldSkipTextNode(node: Text | null): boolean {
  if (!node || !node.parentElement) {
    return true;
  }
  if (!node.nodeValue || node.nodeValue.trim().length < 4) {
    return true;
  }
  return isSkippedTextParent(node.parentElement);
}
