// Resolve which IocMark sits under a viewport point (hover / click hit-test).

import { cs, type IocMark } from '@/content/state';

type CaretPositionLike = {
  offsetNode: Node;
  offset: number;
};

function caretAtPoint(x: number, y: number): CaretPositionLike | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => CaretPositionLike | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (typeof doc.caretPositionFromPoint === 'function') {
    try {
      return doc.caretPositionFromPoint(x, y);
    } catch {
      return null;
    }
  }
  if (typeof doc.caretRangeFromPoint === 'function') {
    try {
      const range = doc.caretRangeFromPoint(x, y);
      if (!range) {
        return null;
      }
      return { offsetNode: range.startContainer, offset: range.startOffset };
    } catch {
      return null;
    }
  }
  return null;
}

/** Map caret API result to a text node + character offset when possible. */
export function resolveCaretToText(
  caret: CaretPositionLike,
): { textNode: Text; offset: number } | null {
  if (caret.offsetNode instanceof Text) {
    return { textNode: caret.offsetNode, offset: caret.offset };
  }
  if (!(caret.offsetNode instanceof Element)) {
    return null;
  }
  // Element caret: offset is a child index, not a character offset.
  const children = caret.offsetNode.childNodes;
  const idx = Math.min(Math.max(caret.offset, 0), children.length);
  const around = [children[idx], children[idx - 1], children[0]];
  for (let i = 0; i < around.length; i++) {
    const node = around[i];
    if (node instanceof Text) {
      const offset = node === children[idx - 1] ? node.length : 0;
      return { textNode: node, offset };
    }
  }
  return null;
}

/** Find a mark whose offsets cover caret position in a text node. */
export function findMarkAtTextOffset(
  textNode: Text,
  offset: number,
  marks: readonly IocMark[] = cs.iocMarks,
): IocMark | null {
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i]!;
    if (mark.textNode !== textNode) {
      continue;
    }
    // Exclusive end matches DOM Range semantics (caret after IoC is outside the mark).
    if (offset >= mark.start && offset < mark.end) {
      return mark;
    }
  }
  return null;
}

/** True when a viewport point lies inside any client rect of the mark range. */
export function pointHitsMarkRect(mark: IocMark, x: number, y: number): boolean {
  try {
    const rects = mark.range.getClientRects();
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i]!;
      if (r.width === 0 && r.height === 0) {
        continue;
      }
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Hit-test IoC marks under a viewport point.
 * Prefer geometry (range client rects) — reliable on nested SPA markup where
 * caretPositionFromPoint often returns an Element, not a Text node.
 * Fall back to caret → text-offset mapping when geometry misses.
 */
export function markAtPoint(x: number, y: number): IocMark | null {
  if (cs.iocMarks.length === 0) {
    return null;
  }
  for (let i = 0; i < cs.iocMarks.length; i++) {
    const mark = cs.iocMarks[i]!;
    if (pointHitsMarkRect(mark, x, y)) {
      return mark;
    }
  }
  const caret = caretAtPoint(x, y);
  if (!caret) {
    return null;
  }
  const resolved = resolveCaretToText(caret);
  if (!resolved) {
    return null;
  }
  return findMarkAtTextOffset(resolved.textNode, resolved.offset);
}
