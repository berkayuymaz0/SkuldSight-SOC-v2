// Overlay badge visibility utilities: viewport, clipping, and sticky occlusion checks.

const OVERLAY_SELECTOR = '[data-vt-badge-overlay], [data-vt-domain-panel]';

/** Top-zone threshold where sticky-header exposure checks are required. */
const STICKY_EXPOSE_ZONE_PX = 180;

/** Shared container selectors (tables/code lines) to avoid false occlusion negatives. */
const CONTENT_CELL_SELECTOR =
  'td, th, [data-line], [data-code-line], .blob-code, .react-code-line, tr[data-position], pre, code';

let styleCacheDepth = 0;
let styleCache: WeakMap<Element, CSSStyleDeclaration> | null = null;

/** Cache getComputedStyle results for one syncAllBadges tick. */
export function beginVisibilityStyleCache(): void {
  styleCacheDepth += 1;
  if (!styleCache) {
    styleCache = new WeakMap();
  }
}

export function endVisibilityStyleCache(): void {
  if (styleCacheDepth > 0) {
    styleCacheDepth -= 1;
  }
  if (styleCacheDepth === 0) {
    styleCache = null;
  }
}

function getCachedComputedStyle(el: Element): CSSStyleDeclaration {
  if (styleCache) {
    const cached = styleCache.get(el);
    if (cached) {
      return cached;
    }
    const style = window.getComputedStyle(el);
    styleCache.set(el, style);
    return style;
  }
  return window.getComputedStyle(el);
}

function sharedContentContainer(anchor: Element, el: Element): boolean {
  const a = anchor.closest(CONTENT_CELL_SELECTOR);
  const b = el.closest(CONTENT_CELL_SELECTOR);
  return !!a && a === b;
}

function isStickyOrFixedOccluder(el: Element, anchor: Element, x: number, y: number): boolean {
  if (el.contains(anchor) || anchor.contains(el)) {
    return false;
  }
  const style = getCachedComputedStyle(el);
  if (style.position !== 'sticky' && style.position !== 'fixed') {
    return false;
  }
  const bounds = el.getBoundingClientRect();
  if (bounds.width === 0 || bounds.height === 0) {
    return false;
  }
  return (
    x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
  );
}

function rectMayBeUnderStickyHeader(rect: DOMRect): boolean {
  return rect.top < STICKY_EXPOSE_ZONE_PX;
}

/** Returns true when rect intersects viewport bounds. */
export function isRectInViewport(rect: DOMRect, margin = 0): boolean {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return (
    rect.bottom > margin &&
    rect.right > margin &&
    rect.top < vh - margin &&
    rect.left < vw - margin
  );
}

/** Returns true when point is inside viewport bounds. */
export function isPointInViewport(x: number, y: number, inset = 0): boolean {
  return (
    x >= inset &&
    y >= inset &&
    x <= window.innerWidth - inset &&
    y <= window.innerHeight - inset
  );
}

/** Returns whether element and ancestors are currently renderable. */
export function isElementRenderable(el: Element | null): boolean {
  let node = el;
  while (node && node !== document.documentElement) {
    const style = getCachedComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
    const opacity = Number.parseFloat(style.opacity);
    if (Number.isFinite(opacity) && opacity === 0) {
      return false;
    }
    node = node.parentElement;
  }
  return !!el?.isConnected;
}

function overflowClips(style: CSSStyleDeclaration): boolean {
  const axes = [style.overflow, style.overflowX, style.overflowY];
  for (let i = 0; i < axes.length; i++) {
    const v = axes[i];
    if (v === 'hidden' || v === 'clip' || v === 'auto' || v === 'scroll') {
      return true;
    }
  }
  return false;
}

/** Returns whether rect remains visible across clipping ancestors. */
export function isRectVisibleInClipAncestors(anchor: Element, rect: DOMRect): boolean {
  let el: Element | null = anchor;
  while (el && el !== document.documentElement) {
    const style = getCachedComputedStyle(el);
    if (overflowClips(style)) {
      const bounds = el.getBoundingClientRect();
      const intersects =
        rect.bottom > bounds.top &&
        rect.top < bounds.bottom &&
        rect.right > bounds.left &&
        rect.left < bounds.right;
      if (!intersects) {
        return false;
      }
    }
    el = el.parentElement;
  }
  return true;
}

function isOwnOverlayElement(el: Element): boolean {
  return !!el.closest(OVERLAY_SELECTOR);
}

/** Check hit stack for anchor while skipping extension overlay elements. */
export function isPointOverAnchor(anchor: Element, x: number, y: number): boolean {
  const stack = document.elementsFromPoint(x, y);
  for (let i = 0; i < stack.length; i++) {
    const el = stack[i]!;
    if (isOwnOverlayElement(el)) {
      continue;
    }
    if (isStickyOrFixedOccluder(el, anchor, x, y)) {
      return false;
    }
    if (el === anchor || anchor.contains(el) || el.contains(anchor)) {
      return true;
    }
    if (sharedContentContainer(anchor, el)) {
      return true;
    }
  }
  return false;
}

/** Sample points over range to verify anchor is exposed (not hidden by sticky header). */
export function isRectExposed(anchor: Element, rect: DOMRect): boolean {
  const cy = rect.top + rect.height / 2;
  const inset = Math.min(4, Math.max(1, rect.width / 4));
  const sampleX = [rect.left + inset, rect.left + rect.width / 2, rect.right - inset];
  for (let i = 0; i < sampleX.length; i++) {
    const x = sampleX[i]!;
    if (x < 0 || x > window.innerWidth || cy < 0 || cy > window.innerHeight) {
      continue;
    }
    if (isPointOverAnchor(anchor, x, cy)) {
      return true;
    }
  }
  return false;
}

/** Validate whether a text-node range rect can render an overlay badge. */
export function isAnchorRenderable(textNode: Text, rect: DOMRect): boolean {
  const parent = textNode.parentElement;
  if (!parent || !textNode.isConnected) {
    return false;
  }
  if (!isElementRenderable(parent)) {
    return false;
  }
  if (!isRectInViewport(rect)) {
    return false;
  }
  if (!isRectVisibleInClipAncestors(parent, rect)) {
    return false;
  }
  if (rectMayBeUnderStickyHeader(rect)) {
    if (!isRectExposed(parent, rect)) {
      return false;
    }
  }
  return true;
}

/** Returns whether text node has at least one visible rect in viewport. */
export function isTextNodeInViewport(textNode: Text): boolean {
  const parent = textNode.parentElement;
  if (!parent || !textNode.isConnected) {
    return false;
  }
  const range = document.createRange();
  try {
    range.selectNodeContents(textNode);
  } catch {
    return false;
  }
  const rects = range.getClientRects();
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i]!;
    if (rect.width === 0 && rect.height === 0) {
      continue;
    }
    if (isRectInViewport(rect) && isRectVisibleInClipAncestors(parent, rect)) {
      return true;
    }
  }
  return false;
}

/** Apply badge visibility state via hidden attribute and marker class. */
export function setBadgeVisible(badge: HTMLButtonElement, visible: boolean): void {
  badge.hidden = !visible;
  badge.classList.toggle('vt-badge-anchor-hidden', !visible);
}
