// IocMark lifecycle: add/remove/move state within CSS Highlight registry.

import {
  clearAllHighlights,
  ensureHighlights,
  getHighlightForState,
  supportsHighlightApi,
  type IocMarkState,
} from '@/content/highlight/registry';
import { hideHoverChipIfMark } from '@/content/highlight/chip-reset';
import { isDomRangeInViewport } from '@/content/badge-visibility';
import { cs, MAX_MARKS, type ContentIocKind, type IocMark } from '@/content/state';

export type { IocMarkState };

/** Margin so near-edge marks are not thrashed during scroll reclaim. */
const OFFSCREEN_RECLAIM_MARGIN_PX = 100;

/**
 * Per-text-node index of marks by `start:end`, so hasMarkForRange avoids an
 * O(iocMarks.length) scan on every candidate range (hot path during mutation/scroll flushes).
 * Rebuilt (reassigned) on clearAllMarks; kept in sync by add/removeMark.
 */
let marksIndex = new WeakMap<Text, Map<string, IocMark>>();

function rangeKey(start: number, end: number): string {
  return `${start}:${end}`;
}

function indexAddMark(mark: IocMark): void {
  let byRange = marksIndex.get(mark.textNode);
  if (!byRange) {
    byRange = new Map();
    marksIndex.set(mark.textNode, byRange);
  }
  byRange.set(rangeKey(mark.start, mark.end), mark);
}

function indexRemoveMark(mark: IocMark): void {
  const byRange = marksIndex.get(mark.textNode);
  byRange?.delete(rangeKey(mark.start, mark.end));
}

function createRangeForOffsets(textNode: Text, start: number, end: number): Range | null {
  const text = String(textNode.nodeValue || '');
  if (start < 0 || end > text.length || start >= end) {
    return null;
  }
  const range = document.createRange();
  try {
    range.setStart(textNode, start);
    range.setEnd(textNode, end);
  } catch {
    return null;
  }
  return range;
}

/** Remove a mark from its highlight set and from cs.iocMarks. */
export function removeMark(mark: IocMark): void {
  hideHoverChipIfMark(mark);
  const highlight = getHighlightForState(mark.state);
  try {
    highlight?.delete(mark.range);
  } catch {
    // Range may already be detached.
  }
  const idx = cs.iocMarks.indexOf(mark);
  if (idx >= 0) {
    cs.iocMarks.splice(idx, 1);
  }
  indexRemoveMark(mark);
}

/** Move a mark between highlight state buckets (pending -> verdict). */
export function moveMarkState(mark: IocMark, next: IocMarkState): void {
  if (mark.state === next) {
    return;
  }
  const from = getHighlightForState(mark.state);
  const to = getHighlightForState(next);
  try {
    from?.delete(mark.range);
  } catch {
    // ignore
  }
  try {
    to?.add(mark.range);
  } catch {
    // ignore
  }
  mark.state = next;
}

/** Apply the same state to every mark with matching kind+value. */
export function moveMarksForValue(
  kind: ContentIocKind,
  value: string,
  next: IocMarkState,
): void {
  const norm = String(value || '').toLowerCase();
  for (let i = 0; i < cs.iocMarks.length; i++) {
    const mark = cs.iocMarks[i]!;
    if (mark.kind !== kind) {
      continue;
    }
    if (String(mark.value || '').toLowerCase() !== norm) {
      continue;
    }
    moveMarkState(mark, next);
  }
}

/** Drop marks whose text nodes left the document. */
export function pruneDetachedMarks(): void {
  for (let i = cs.iocMarks.length - 1; i >= 0; i--) {
    const mark = cs.iocMarks[i]!;
    if (!mark.textNode.isConnected) {
      removeMark(mark);
    }
  }
}

/**
 * Drop marks whose ranges no longer intersect the viewport.
 * Frees MAX_MARKS slots so newly visible IoCs (e.g. long CSV/raw files) can be painted.
 */
export function pruneOffscreenMarks(margin = OFFSCREEN_RECLAIM_MARGIN_PX): number {
  let removed = 0;
  for (let i = cs.iocMarks.length - 1; i >= 0; i--) {
    const mark = cs.iocMarks[i]!;
    if (!mark.textNode.isConnected) {
      removeMark(mark);
      removed += 1;
      continue;
    }
    if (!isDomRangeInViewport(mark.range, margin)) {
      removeMark(mark);
      removed += 1;
    }
  }
  return removed;
}

/** Remove every mark bound to a specific text node. */
export function removeMarksForTextNode(textNode: Text): void {
  for (let i = cs.iocMarks.length - 1; i >= 0; i--) {
    const mark = cs.iocMarks[i]!;
    if (mark.textNode === textNode) {
      removeMark(mark);
    }
  }
}

/** Drop marks on a text node whose snapshot no longer matches. */
export function removeStaleMarksForTextNode(textNode: Text, snapshot: string): void {
  for (let i = cs.iocMarks.length - 1; i >= 0; i--) {
    const mark = cs.iocMarks[i]!;
    if (mark.textNode === textNode && mark.snapshot !== snapshot) {
      removeMark(mark);
    }
  }
}

/** True when any mark is indexed for this text node (O(1) via marksIndex). */
export function hasAnyMarkForTextNode(textNode: Text): boolean {
  const byRange = marksIndex.get(textNode);
  return !!byRange && byRange.size > 0;
}

/** True when a mark already covers this exact range+snapshot. */
export function hasMarkForRange(
  textNode: Text,
  start: number,
  end: number,
  snapshot: string,
): boolean {
  const byRange = marksIndex.get(textNode);
  const mark = byRange?.get(rangeKey(start, end));
  return !!mark && mark.snapshot === snapshot;
}

/** Free slots by pruning detached marks, and offscreen ones when at capacity. */
export function reclaimMarkBudget(): void {
  pruneDetachedMarks();
  if (cs.iocMarks.length >= MAX_MARKS) {
    pruneOffscreenMarks();
  }
}

/** Returns true if more marks can be accepted after budget reclamation. */
export function canAcceptMoreMarksNow(): boolean {
  reclaimMarkBudget();
  return cs.iocMarks.length < MAX_MARKS;
}

/** Create and register a pending mark for an IoC range. */
export function addMark(opts: {
  textNode: Text;
  start: number;
  end: number;
  kind: ContentIocKind;
  value: string;
  snapshot: string;
  state?: IocMarkState;
}): IocMark | null {
  if (!supportsHighlightApi) {
    return null;
  }
  if (!canAcceptMoreMarksNow()) {
    return null;
  }
  const range = createRangeForOffsets(opts.textNode, opts.start, opts.end);
  if (!range) {
    return null;
  }
  ensureHighlights();
  const state = opts.state ?? 'pending';
  const highlight = getHighlightForState(state);
  if (!highlight) {
    return null;
  }
  try {
    highlight.add(range);
  } catch {
    return null;
  }
  const mark: IocMark = {
    textNode: opts.textNode,
    start: opts.start,
    end: opts.end,
    kind: opts.kind,
    value: opts.value,
    snapshot: opts.snapshot,
    range,
    state,
  };
  cs.iocMarks.push(mark);
  indexAddMark(mark);
  return mark;
}

/** Remove all marks and clear highlight ranges. */
export function clearAllMarks(): void {
  if (cs.hoverChipMark) {
    hideHoverChipIfMark(cs.hoverChipMark);
  }
  cs.iocMarks.length = 0;
  marksIndex = new WeakMap();
  clearAllHighlights();
}

/** Move every painted mark back to pending (e.g. after CLEAR_SCAN_CACHE). */
export function resetAllMarkStatesToPending(): void {
  for (let i = 0; i < cs.iocMarks.length; i++) {
    moveMarkState(cs.iocMarks[i]!, 'pending');
  }
}
