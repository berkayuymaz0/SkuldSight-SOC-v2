// Content IoC scan-pass — viewport text walk + highlight mark recording (Wave 5 peel).

import { MAX_MARKS, MAX_TEXT_NODES_PER_FLUSH, cs } from '@/content/state';
import {
  textNodePlacement,
  estimateVisibleCharWindow,
  isDomRangeInViewport,
} from '@/content/badge-visibility';
import { inlineCacheKey } from '@/content/page-ioc';
import { isContentIocKindEnabled } from '@/shared/page-ioc/prefs';
import { inlineScanCacheGet } from '@/content/panel/index';
import { shouldSkipTextNode } from '@/content/content-scan';
import { knownCveState } from '@/content/cve-card';
import { collectMarkRanges, textMayHoldMark, type MarkRange } from '@/content/mark-ranges';
import { isInsideOwnVtDecoration } from '@/content/own-ui';
import {
  addMark,
  canAcceptMoreMarksNow,
  reclaimMarkBudget,
  createRangeForParts,
  markParts,
  marksForTextNode,
  pruneDetachedMarks,
  removeMarksBulk,
  removeMarksForTextNode,
  supportsHighlightApi,
  unscannedState,
} from '@/content/highlight';
import { payloadToBadgeRisk } from '@/content/content-utils';
import { runAround, touchesText, type TextRun } from '@/content/text-runs';
import { isCommonOrOwnDomain } from '@/shared/scan/common-domains';
import type { IocMark, IocMarkState, MarkPart } from '@/content/state';

export type ScanPassResult = {
  /** Hit text-node or mark budget before finishing the root. */
  incomplete: boolean;
  /** Stopped at MAX_TEXT_NODES_PER_FLUSH (not mark capacity) — a follow-up pass makes progress. */
  hitNodeLimit: boolean;
  /** At least one text node was considered under this root. */
  scannedAny: boolean;
};

export type ObserveScanHooks = {
  /** Called when an open shadow root is discovered during the walk. */
  onShadowRoot?: (shadow: ShadowRoot) => void;
};

/**
 * Text nodes fully scanned while visible in the current viewport epoch (snapshot-keyed).
 * Skipping them lets a pass that stopped at MAX_TEXT_NODES_PER_FLUSH resume with the
 * next nodes instead of re-walking the same first 400 forever. Scroll/resize/restart
 * bump the epoch (new visible window); text edits change the snapshot.
 */
let scanEpoch = 0;
let scannedInEpoch = new WeakMap<Text, { epoch: number; snapshot: string }>();

/** New viewport window (scroll, resize, observer restart): every node is eligible again. */
export function bumpScanEpoch(): void {
  scanEpoch += 1;
}

function wasScannedThisEpoch(node: Text): boolean {
  const seen = scannedInEpoch.get(node);
  return !!seen && seen.epoch === scanEpoch && seen.snapshot === (node.nodeValue || '');
}

/** Test helper: forget every scanned node. */
export function resetScannedTextNodes(): void {
  scannedInEpoch = new WeakMap();
  scanEpoch = 0;
}

function resolveMarkState(kind: MarkRange['kind'], value: string, common: boolean): IocMarkState {
  if (kind === 'cve') {
    return knownCveState(value) ?? 'pending';
  }
  const cached = inlineScanCacheGet(inlineCacheKey(kind, value));
  return cached?.ok ? payloadToBadgeRisk(cached) : unscannedState(common);
}

/** Text this far outside the viewport is marked ahead, so a short scroll finds it ready. */
const PREFETCH_MARGIN_PX = 200;
/**
 * Only while marks are plentiful. Near the limit, off-screen marks are dropped to make room;
 * marking ahead would add the same ones again, over and over.
 */
const PREFETCH_MAX_MARKS = MAX_MARKS * 0.75;

function markMargin(): number {
  return cs.iocMarks.length < PREFETCH_MAX_MARKS ? PREFETCH_MARGIN_PX : 0;
}

/** Node-local slices of `[start, end)` in the run. */
function partsOf(run: TextRun, start: number, end: number): MarkPart[] {
  const parts: MarkPart[] = [];
  for (const { node, at } of run.parts) {
    const from = Math.max(start - at, 0);
    const to = Math.min(end - at, node.data.length);
    if (from < to) {
      parts.push({ textNode: node, start: from, end: to, snapshot: node.data });
    }
  }
  return parts;
}

/**
 * Drops marks of the run's nodes that a fresh look at the same text does not confirm (edited
 * text, or a neighbour that turned `example.org` into `evil.example.org`). Returns the ones kept.
 */
function dropOutdatedMarks(
  run: TextRun,
  fresh: ReadonlySet<string>,
  scanned: { lo: number; hi: number },
): Set<string> {
  const offsets = new Map(run.parts.map(({ node, at }) => [node, at]));
  const kept = new Set<string>();
  const drop = new Set<IocMark>();
  for (const { node } of run.parts) {
    for (const mark of marksForTextNode(node)) {
      const parts = markParts(mark);
      const last = parts[parts.length - 1]!;
      const start = (offsets.get(mark.textNode) ?? Number.NaN) + mark.start;
      const end = (offsets.get(last.textNode) ?? Number.NaN) + last.end;
      const key = `${start}:${end}`;
      const outside = end <= scanned.lo || start >= scanned.hi;
      // Where the run was cut, this look cannot tell; the one that made the mark could.
      const beyondCut =
        (!!run.cutStart && !(start > 0)) || (!!run.cutEnd && !(end < run.text.length));
      if (
        parts.every((part) => part.snapshot === part.textNode.data) &&
        (outside || beyondCut || fresh.has(key))
      ) {
        kept.add(key);
      } else {
        drop.add(mark);
      }
    }
  }
  removeMarksBulk(drop);
  return kept;
}

/**
 * Record the IoCs of one run as CSS highlight marks (non-destructive).
 * - `done`: every IoC in the run was considered (safe to skip for this epoch)
 * - `partial`: some ranges were outside the viewport / line window (rescan later)
 * - `capacity`: MAX_MARKS stopped the run part-way
 */
type RecordOutcome = 'done' | 'partial' | 'capacity';

/** Giant single text nodes (raw CSV / pre) are read alone, and only near the viewport. */
const GIANT_TEXT_NODE_CHARS = 8_192;

function runFor(node: Text): TextRun {
  return node.data.length > GIANT_TEXT_NODE_CHARS
    ? { text: node.data, parts: [{ node, at: 0 }] }
    : runAround(node);
}

/** Walks the neighbours, so ask it only for text on or near the screen. */
function isPartOfSplitIoc(node: Text): boolean {
  const run = runAround(node, true);
  return run.parts.length > 1 && textMayHoldMark(run.text);
}

function recordIocsForRun(run: TextRun): RecordOutcome {
  // For a single node, use the line window when available so IoC-dense <pre> blocks avoid
  // per-range getClientRects layout cost. It is line-bounded, so it cuts no token.
  const single = run.parts.length === 1 ? run.parts[0]!.node : null;
  const margin = markMargin();
  const visibleWindow = single && estimateVisibleCharWindow(single, run.text, margin);
  const scanned =
    visibleWindow && run.text.length > GIANT_TEXT_NODE_CHARS
      ? visibleWindow
      : { lo: 0, hi: run.text.length };
  const ranges = collectMarkRanges(run.text.slice(scanned.lo, scanned.hi))
    .map((r) => ({ ...r, start: r.start + scanned.lo, end: r.end + scanned.lo }))
    .filter((r) => !(run.cutStart && r.start === 0) && !(run.cutEnd && r.end === run.text.length));
  const kept = dropOutdatedMarks(run, new Set(ranges.map((r) => `${r.start}:${r.end}`)), scanned);

  let outcome: RecordOutcome = scanned.hi - scanned.lo < run.text.length ? 'partial' : 'done';
  for (const r of ranges) {
    if (!isContentIocKindEnabled(cs.contentIocKinds, r.kind) || kept.has(`${r.start}:${r.end}`)) {
      continue;
    }
    if (!canAcceptMoreMarksNow()) {
      return 'capacity';
    }
    const [first, ...rest] = partsOf(run, r.start, r.end);
    if (!first) {
      continue;
    }
    // Cheap overlap when line→rect window mapped; otherwise per-range viewport check.
    if (visibleWindow) {
      if (r.end <= visibleWindow.lo || r.start >= visibleWindow.hi) {
        outcome = 'partial';
        continue;
      }
    } else {
      const range = createRangeForParts([first, ...rest]);
      if (!range || !isDomRangeInViewport(range, margin)) {
        outcome = 'partial';
        continue;
      }
    }
    const common = r.kind !== 'cve' && isCommonOrOwnDomain(r.kind, r.value, location.hostname);
    addMark({
      ...first,
      rest: rest.length ? rest : undefined,
      kind: r.kind,
      value: r.value,
      state: resolveMarkState(r.kind, r.value, common),
      common,
    });
  }
  return outcome;
}

/**
 * Text nodes under `root` (open shadow roots included) that can hold an IoC, alone or joined
 * with their neighbours: those on screen first, then those just outside it.
 * Closed shadows are inaccessible by design.
 */
export function collectVisibleTextNodes(
  root: Node,
  limit: number,
  hooks: ObserveScanHooks = {},
): { nodes: Text[]; hitLimit: boolean } {
  const nodes: Text[] = [];
  const near: Text[] = [];
  const count = () => nodes.length + near.length;
  let hitLimit = false;

  const visit = (scope: Node | ShadowRoot): void => {
    if (count() >= limit) {
      hitLimit = true;
      return;
    }
    if (scope instanceof Element && isInsideOwnVtDecoration(scope)) {
      return;
    }
    if (scope instanceof ShadowRoot) {
      hooks.onShadowRoot?.(scope);
    }
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      if (count() >= limit) {
        hitLimit = true;
        return;
      }
      const cur = walker.currentNode;
      if (cur instanceof Element) {
        if (isInsideOwnVtDecoration(cur)) {
          continue;
        }
        const shadow = cur.shadowRoot;
        if (shadow) {
          visit(shadow);
        }
        continue;
      }
      if (!(cur instanceof Text) || wasScannedThisEpoch(cur) || shouldSkipTextNode(cur)) {
        continue;
      }
      // `185.220.` says nothing alone; `185.220.<wbr>101.4` does.
      const alone = textMayHoldMark(cur.data);
      if (!alone && (cur.data.length > GIANT_TEXT_NODE_CHARS || !touchesText(cur))) {
        continue;
      }
      // Always prefer on-screen text so mutation inserts cannot fill MAX_MARKS offscreen.
      const placement = textNodePlacement(cur, PREFETCH_MARGIN_PX);
      if (placement && (alone || isPartOfSplitIoc(cur))) {
        (placement === 'visible' ? nodes : near).push(cur);
      }
    }
  };

  visit(root);
  return { nodes: [...nodes, ...near], hitLimit };
}

/** Scan visible text nodes under root and add highlight marks. */
export function processVisibleTextIocs(
  root: Node | null,
  hooks: ObserveScanHooks = {},
): ScanPassResult {
  if (!supportsHighlightApi) {
    return { incomplete: false, hitNodeLimit: false, scannedAny: false };
  }
  pruneDetachedMarks();
  const base =
    root && (root.nodeType === Node.ELEMENT_NODE || root.nodeType === Node.DOCUMENT_FRAGMENT_NODE)
      ? root
      : document.body || document.documentElement;
  if (!base) {
    return { incomplete: false, hitNodeLimit: false, scannedAny: false };
  }
  reclaimMarkBudget();
  const { nodes, hitLimit } = collectVisibleTextNodes(base, MAX_TEXT_NODES_PER_FLUSH, hooks);
  let incomplete = hitLimit;
  const scannedAny = nodes.length > 0;
  const seen = new Set<Text>();
  for (const node of nodes) {
    if (seen.has(node)) {
      continue;
    }
    const run = runFor(node);
    const outcome = recordIocsForRun(run);
    if (outcome === 'capacity') {
      incomplete = true;
      break;
    }
    const lastPart = run.parts.length - 1;
    for (const [i, part] of run.parts.entries()) {
      // An IoC at a cut edge was left for a look of its own.
      if (part.node !== node && ((run.cutStart && i === 0) || (run.cutEnd && i === lastPart))) {
        continue;
      }
      seen.add(part.node);
      if (outcome === 'done') {
        scannedInEpoch.set(part.node, { epoch: scanEpoch, snapshot: part.node.data });
      }
    }
  }
  return { incomplete, hitNodeLimit: hitLimit, scannedAny };
}

/** The text next to this node changed, so it may read differently now: scan it again. */
export function forgetScannedText(node: Text): void {
  scannedInEpoch.delete(node);
}

/** Removed subtree: drop its marks and scan memory (a re-inserted node is rescanned). */
export function pruneMarksInSubtree(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    scannedInEpoch.delete(node as Text);
    removeMarksForTextNode(node as Text);
    return;
  }
  if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (walker.currentNode instanceof Text) {
        scannedInEpoch.delete(walker.currentNode);
        removeMarksForTextNode(walker.currentNode);
      }
    }
    if (node instanceof Element && node.shadowRoot) {
      pruneMarksInSubtree(node.shadowRoot);
    }
  }
}
