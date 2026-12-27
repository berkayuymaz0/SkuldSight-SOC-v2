// Overlay / viewport helpers used by scan gates (clip + viewport only).

/** True when rect intersects the viewport grown by `margin` px on every side. */
export function isRectInViewport(rect: DOMRect, margin = 0): boolean {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return (
    rect.bottom > -margin &&
    rect.right > -margin &&
    rect.top < vh + margin &&
    rect.left < vw + margin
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
    const style = window.getComputedStyle(el);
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

/** Whether the text node is on screen, within `margin` px of it, or neither. */
export function textNodePlacement(textNode: Text, margin: number): 'visible' | 'near' | null {
  const parent = textNode.parentElement;
  if (!parent || !textNode.isConnected) {
    return null;
  }
  const range = document.createRange();
  try {
    range.selectNodeContents(textNode);
  } catch {
    return null;
  }
  let near = false;
  const rects = range.getClientRects();
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i]!;
    if (rect.width === 0 && rect.height === 0) {
      continue;
    }
    if (!isRectInViewport(rect, margin) || !isRectVisibleInClipAncestors(parent, rect)) {
      continue;
    }
    if (isRectInViewport(rect)) {
      return 'visible';
    }
    near = true;
  }
  return near ? 'near' : null;
}

/**
 * True when a Range's client rects intersect the viewport (optional margin)
 * and remain visible through clipping ancestors when an anchor is available.
 */
export function isDomRangeInViewport(range: Range, margin = 0): boolean {
  try {
    const common = range.commonAncestorContainer;
    const anchor =
      common && common.nodeType === Node.ELEMENT_NODE
        ? (common as Element)
        : common?.parentElement ?? null;
    const rects = range.getClientRects();
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i]!;
      if (rect.width === 0 && rect.height === 0) {
        continue;
      }
      if (!isRectInViewport(rect, margin)) {
        continue;
      }
      if (anchor && !isRectVisibleInClipAncestors(anchor, rect)) {
        continue;
      }
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * For large preformatted / multi-line text nodes, estimate the character
 * offset window currently intersecting the viewport by mapping line rects.
 * Returns null when geometry cannot be mapped reliably.
 */
export function estimateVisibleCharWindow(
  textNode: Text,
  text: string,
  margin = 120,
): { lo: number; hi: number } | null {
  if (!textNode.isConnected || text.length === 0) {
    return null;
  }
  const lineStarts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10 /* \n */) {
      lineStarts.push(i + 1);
    }
  }
  const probe = document.createRange();
  try {
    probe.selectNodeContents(textNode);
  } catch {
    return null;
  }
  const rects = probe.getClientRects();
  // One client rect per line is the common <pre>/raw-file case.
  if (rects.length < 2 || Math.abs(rects.length - lineStarts.length) > 2) {
    return null;
  }
  let lo = text.length;
  let hi = 0;
  let any = false;
  const n = Math.min(rects.length, lineStarts.length);
  for (let i = 0; i < n; i++) {
    const rect = rects[i]!;
    if (rect.width === 0 && rect.height === 0) {
      continue;
    }
    if (!isRectInViewport(rect, margin)) {
      continue;
    }
    any = true;
    const lineStart = lineStarts[i]!;
    const lineEnd = i + 1 < lineStarts.length ? lineStarts[i + 1]! : text.length;
    if (lineStart < lo) {
      lo = lineStart;
    }
    if (lineEnd > hi) {
      hi = lineEnd;
    }
  }
  if (!any || lo >= hi) {
    return null;
  }
  return { lo, hi };
}
