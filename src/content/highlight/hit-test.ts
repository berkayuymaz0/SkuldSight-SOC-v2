// Resolve which IocMark sits under a viewport point (hover / click hit-test).

import { findIndexedMarkAtOffset, markCoversOffset, markParts } from '@/content/highlight/marks';
import { isInsideOwnVtDecoration } from '@/content/own-ui';
import { cs, type IocMark } from '@/content/state';

type CaretPositionLike = {
  offsetNode: Node;
  offset: number;
};

/** Avoid `instanceof Text` — `Text` is undefined under Vitest's node env. */
function isTextNode(node: Node): node is Text {
  return node.nodeType === 3; // Node.TEXT_NODE
}

function isElementNode(node: Node): node is Element {
  return node.nodeType === 1; // Node.ELEMENT_NODE
}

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
  if (isTextNode(caret.offsetNode)) {
    return { textNode: caret.offsetNode, offset: caret.offset };
  }
  if (!isElementNode(caret.offsetNode)) {
    return null;
  }
  // Element caret: offset is a child index, not a character offset.
  const children = caret.offsetNode.childNodes;
  const idx = Math.min(Math.max(caret.offset, 0), children.length);
  const around = [children[idx], children[idx - 1], children[0]];
  for (let i = 0; i < around.length; i++) {
    const node = around[i];
    if (node && isTextNode(node)) {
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
    if (markCoversOffset(mark, textNode, offset)) {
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

function topMeaningfulElementAt(x: number, y: number): Element | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const doc = document as Document & {
    elementsFromPoint?: (x: number, y: number) => Element[];
    elementFromPoint?: (x: number, y: number) => Element | null;
  };
  try {
    if (typeof doc.elementsFromPoint === 'function') {
      const stack = doc.elementsFromPoint(x, y);
      for (let i = 0; i < stack.length; i++) {
        const el = stack[i]!;
        if (isInsideOwnVtDecoration(el)) {
          continue;
        }
        return el;
      }
      return null;
    }
    if (typeof doc.elementFromPoint === 'function') {
      const top = doc.elementFromPoint(x, y);
      if (!top || isInsideOwnVtDecoration(top)) {
        return null;
      }
      return top;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * True when the topmost non-own element at (x,y) lies on the ancestor chain of one of the
 * mark's text nodes (covers nested spans / wrapping anchors; rejects covering siblings).
 * The document reports a shadow host for anything inside it, so the chain continues there.
 */
export function isMarkTopmostAtPoint(mark: IocMark, x: number, y: number): boolean {
  if (typeof document === 'undefined') {
    return true;
  }
  const top = topMeaningfulElementAt(x, y);
  if (!top) {
    // Empty / only own UI — keep geometry hit.
    return true;
  }
  return markParts(mark).some((part) => {
    let n: Node | null = part.textNode;
    while (n) {
      if (n === top) {
        return true;
      }
      n = n.parentNode ?? (n as ShadowRoot).host ?? null;
    }
    return false;
  });
}

/** Dense pages: skip full-array getClientRects sweep after caret miss. */
export const MARK_AT_POINT_DENSE_THRESHOLD = 120;
/** Cap geometry candidates that call getClientRects (cheapen dense fallback). */
export const MARK_AT_POINT_MAX_GEOMETRY = 32;

/**
 * Hit-test IoC marks under a viewport point.
 * Prefer caret Text hits; geometry fallback is capped on dense mark sets.
 */
export function markAtPoint(x: number, y: number): IocMark | null {
  if (cs.iocMarks.length === 0) {
    return null;
  }

  // Primary: caret only when offsetNode is Text (geometry-first contract).
  const caret = caretAtPoint(x, y);
  if (caret && isTextNode(caret.offsetNode)) {
    const byIndex =
      findIndexedMarkAtOffset(caret.offsetNode, caret.offset) ||
      findMarkAtTextOffset(caret.offsetNode, caret.offset);
    if (byIndex && isMarkTopmostAtPoint(byIndex, x, y)) {
      return byIndex;
    }
  }

  // Parent-first: when caret landed on an Element, resolve text before geometry.
  if (caret && !isTextNode(caret.offsetNode)) {
    const resolved = resolveCaretToText(caret);
    if (resolved) {
      const byIndex =
        findIndexedMarkAtOffset(resolved.textNode, resolved.offset) ||
        findMarkAtTextOffset(resolved.textNode, resolved.offset);
      if (byIndex && isMarkTopmostAtPoint(byIndex, x, y)) {
        return byIndex;
      }
    }
  }

  // Geometry fallback: coarse bbox, nearest-first on dense pages, then topmost.
  const dense = cs.iocMarks.length >= MARK_AT_POINT_DENSE_THRESHOLD;
  const PAD = 2;
  type Candidate = { mark: IocMark; dist2: number; inBox: boolean };
  const candidates: Candidate[] = [];
  for (let i = 0; i < cs.iocMarks.length; i++) {
    const mark = cs.iocMarks[i]!;
    try {
      const box = mark.range.getBoundingClientRect();
      if (
        box.width > 0 &&
        box.height > 0 &&
        (x < box.left - PAD ||
          x > box.right + PAD ||
          y < box.top - PAD ||
          y > box.bottom + PAD)
      ) {
        continue;
      }
      const inBox =
        x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      const dx = cx - x;
      const dy = cy - y;
      candidates.push({ mark, dist2: dx * dx + dy * dy, inBox });
    } catch {
      candidates.push({ mark, dist2: Number.POSITIVE_INFINITY, inBox: false });
    }
  }
  if (dense && candidates.length > MARK_AT_POINT_MAX_GEOMETRY) {
    // Prefer true point-in-bbox hits so large overlapping marks aren't dropped
    // when their center ranks below nearer PAD-only / center-distance candidates.
    candidates.sort((a, b) => {
      if (a.inBox !== b.inBox) {
        return a.inBox ? -1 : 1;
      }
      return a.dist2 - b.dist2;
    });
    candidates.length = MARK_AT_POINT_MAX_GEOMETRY;
  }
  for (let i = 0; i < candidates.length; i++) {
    const mark = candidates[i]!.mark;
    if (!pointHitsMarkRect(mark, x, y)) {
      continue;
    }
    if (!isMarkTopmostAtPoint(mark, x, y)) {
      continue;
    }
    return mark;
  }

  return null;
}
