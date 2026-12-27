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
import { inlineCacheKey } from '@/content/content-utils';
import { cs, MAX_MARKS, type ContentIocKind, type IocMark, type MarkPart } from '@/content/state';

export type { IocMarkState };

/** Every text node the mark covers, in order. */
export function markParts(mark: IocMark): readonly MarkPart[] {
  return mark.rest ? [mark, ...mark.rest] : [mark];
}

function isMarkConnected(mark: IocMark): boolean {
  return markParts(mark).every((part) => part.textNode.isConnected);
}

/**
 * Per-text-node index of marks by `start:end`, so lookups avoid an O(iocMarks.length) scan
 * (hot path during mutation/scroll flushes). A split IoC is indexed under each of its nodes.
 * Rebuilt (reassigned) on clearAllMarks; kept in sync by add/removeMark.
 */
let marksIndex = new WeakMap<Text, Map<string, IocMark>>();

function rangeKey(start: number, end: number): string {
  return `${start}:${end}`;
}

function indexAddMark(mark: IocMark): void {
  for (const { textNode, start, end } of markParts(mark)) {
    let byRange = marksIndex.get(textNode);
    if (!byRange) {
      byRange = new Map();
      marksIndex.set(textNode, byRange);
    }
    byRange.set(rangeKey(start, end), mark);
  }
}

function indexRemoveMark(mark: IocMark): void {
  for (const { textNode, start, end } of markParts(mark)) {
    const byRange = marksIndex.get(textNode);
    if (byRange?.get(rangeKey(start, end)) === mark) {
      byRange.delete(rangeKey(start, end));
    }
  }
}

/** One Range over all parts, or null when an offset no longer fits its node. */
export function createRangeForParts(parts: readonly MarkPart[]): Range | null {
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!first || !last) {
    return null;
  }
  for (const { textNode, start, end } of parts) {
    if (start < 0 || end > textNode.length || start >= end) {
      return null;
    }
  }
  const range = document.createRange();
  try {
    range.setStart(first.textNode, first.start);
    range.setEnd(last.textNode, last.end);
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
  // Prefer O(1)-ish index sync; rebuild array without indexOf when possible.
  const next: IocMark[] = [];
  for (let i = 0; i < cs.iocMarks.length; i++) {
    if (cs.iocMarks[i] !== mark) {
      next.push(cs.iocMarks[i]!);
    }
  }
  if (next.length !== cs.iocMarks.length) {
    cs.iocMarks.length = 0;
    for (let i = 0; i < next.length; i++) {
      cs.iocMarks.push(next[i]!);
    }
  }
  indexRemoveMark(mark);
}

/** Bulk-remove marks (single array rebuild — avoids O(n²) prune loops). */
export function removeMarksBulk(toRemove: ReadonlySet<IocMark>): number {
  if (toRemove.size === 0) {
    return 0;
  }
  const kept: IocMark[] = [];
  let removed = 0;
  for (let i = 0; i < cs.iocMarks.length; i++) {
    const mark = cs.iocMarks[i]!;
    if (!toRemove.has(mark)) {
      kept.push(mark);
      continue;
    }
    removed += 1;
    hideHoverChipIfMark(mark);
    const highlight = getHighlightForState(mark.state);
    try {
      highlight?.delete(mark.range);
    } catch {
      // Range may already be detached.
    }
    indexRemoveMark(mark);
  }
  cs.iocMarks.length = 0;
  for (let i = 0; i < kept.length; i++) {
    cs.iocMarks.push(kept[i]!);
  }
  return removed;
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
  const norm = inlineCacheKey(kind, value);
  for (let i = 0; i < cs.iocMarks.length; i++) {
    const mark = cs.iocMarks[i]!;
    if (mark.kind !== kind) {
      continue;
    }
    if (inlineCacheKey(mark.kind, mark.value) !== norm) {
      continue;
    }
    moveMarkState(mark, next);
  }
}

/** Drop marks whose text nodes left the document. */
export function pruneDetachedMarks(): void {
  const drop = new Set<IocMark>();
  for (let i = 0; i < cs.iocMarks.length; i++) {
    const mark = cs.iocMarks[i]!;
    if (!isMarkConnected(mark)) {
      drop.add(mark);
    }
  }
  removeMarksBulk(drop);
}

/**
 * Drop marks whose ranges no longer intersect the viewport.
 * Frees MAX_MARKS slots so newly visible IoCs (e.g. long CSV/raw files) can be painted.
 * Stops once `stopAfter` slots are freed (capacity reclaim).
 */
export function pruneOffscreenMarks(
  margin = 0,
  stopAfter = Number.POSITIVE_INFINITY,
): number {
  const drop = new Set<IocMark>();
  for (let i = 0; i < cs.iocMarks.length; i++) {
    if (drop.size >= stopAfter) {
      break;
    }
    const mark = cs.iocMarks[i]!;
    if (!isMarkConnected(mark)) {
      drop.add(mark);
      continue;
    }
    if (!isDomRangeInViewport(mark.range, margin)) {
      drop.add(mark);
    }
  }
  return removeMarksBulk(drop);
}

/**
 * Remove every mark bound to a specific text node. Marks only enter via addMark, which
 * indexes them, so an unindexed node has none — no O(marks) fallback scan. (The old
 * fallback made removing a 20k-node subtree with 600 marks ~5× slower, synchronously
 * inside the MutationObserver callback.)
 */
export function removeMarksForTextNode(textNode: Text): void {
  const byRange = marksIndex.get(textNode);
  if (byRange && byRange.size > 0) {
    removeMarksBulk(new Set(byRange.values()));
  }
}

/** Indexed offset hit for a text node (avoids scanning all marks). */
export function findIndexedMarkAtOffset(textNode: Text, offset: number): IocMark | null {
  const byRange = marksIndex.get(textNode);
  if (!byRange) {
    return null;
  }
  for (const mark of byRange.values()) {
    if (markCoversOffset(mark, textNode, offset)) {
      return mark;
    }
  }
  return null;
}

/** Exclusive end matches DOM Range semantics (caret after the IoC is outside the mark). */
export function markCoversOffset(mark: IocMark, textNode: Text, offset: number): boolean {
  return markParts(mark).some(
    (part) => part.textNode === textNode && offset >= part.start && offset < part.end,
  );
}

/** Marks that cover any part of this text node. */
export function marksForTextNode(textNode: Text): IocMark[] {
  return [...(marksIndex.get(textNode)?.values() ?? [])];
}

/** True when any mark is indexed for this text node (O(1) via marksIndex). */
export function hasAnyMarkForTextNode(textNode: Text): boolean {
  const byRange = marksIndex.get(textNode);
  return !!byRange && byRange.size > 0;
}

/** Free slots by pruning detached marks, and offscreen ones when at capacity. */
export function reclaimMarkBudget(): void {
  pruneDetachedMarks();
  if (cs.iocMarks.length >= MAX_MARKS) {
    // Free a modest batch of slots then stop (avoid full-list layout thrash).
    const need = Math.max(32, Math.min(120, cs.iocMarks.length - MAX_MARKS + 64));
    pruneOffscreenMarks(0, need);
  }
}

/** Length-only check — call `reclaimMarkBudget` once per flush before hot loops. */
export function canAcceptMoreMarksNow(): boolean {
  return cs.iocMarks.length < MAX_MARKS;
}

/** Reclaim once, then length check (for addMark / capacity bail). */
export function ensureMarkBudget(): boolean {
  if (cs.iocMarks.length < MAX_MARKS) {
    return true;
  }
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
  rest?: readonly MarkPart[];
  state?: IocMarkState;
  common?: boolean;
}): IocMark | null {
  if (!supportsHighlightApi) {
    return null;
  }
  if (!ensureMarkBudget()) {
    return null;
  }
  const range = createRangeForParts(opts.rest ? [opts, ...opts.rest] : [opts]);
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
    rest: opts.rest,
    range,
    state,
    common: opts.common,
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

/** How a mark looks while there is no scan result. */
export function unscannedState(common: boolean | undefined): IocMarkState {
  return common ? 'common' : 'pending';
}

/** Move every painted mark back to its unscanned look (e.g. after CLEAR_SCAN_CACHE). */
export function resetAllMarkStatesToPending(): void {
  for (let i = 0; i < cs.iocMarks.length; i++) {
    const mark = cs.iocMarks[i]!;
    moveMarkState(mark, unscannedState(mark.common));
  }
}
