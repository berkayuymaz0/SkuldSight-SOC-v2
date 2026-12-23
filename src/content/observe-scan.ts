// Content IoC scan-pass — viewport text walk + highlight mark recording (Wave 5 peel).

import { MAX_TEXT_NODES_PER_FLUSH, cs } from '@/content/state';
import {
  isTextNodeInViewport,
  estimateVisibleCharWindow,
  isDomRangeInViewport,
} from '@/content/badge-visibility';
import { textMayContainIoc } from '@/shared/page-ioc';
import { inlineCacheKey } from '@/content/page-ioc';
import { isContentIocKindEnabled } from '@/shared/page-ioc/prefs';
import { inlineScanCacheGet } from '@/content/panel/index';
import { collectIocRanges, shouldSkipTextNode } from '@/content/content-scan';
import { isInsideOwnVtDecoration } from '@/content/own-ui';
import {
  addMark,
  canAcceptMoreMarksNow,
  reclaimMarkBudget,
  hasMarkForRange,
  pruneDetachedMarks,
  removeMarksForTextNode,
  removeStaleMarksForTextNode,
  supportsHighlightApi,
} from '@/content/highlight';
import { payloadToBadgeRisk } from '@/content/content-utils';
import type { IocRange } from '@/content/state';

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

function textNodeSnapshot(textNode: Text): string {
  return String(textNode.nodeValue || '');
}

function resolveMarkState(
  kind: IocRange['kind'],
  value: string,
): 'pending' | 'clean' | 'suspicious' | 'malicious' | 'unknown' {
  const cached = inlineScanCacheGet(inlineCacheKey(kind, value));
  if (!cached?.ok) {
    return 'pending';
  }
  return payloadToBadgeRisk(cached);
}

/** Extra viewport margin (px) when deciding if an IoC range is visible. */
const IOC_VIEWPORT_PAD_PX = 40;

/** True when this IoC range currently intersects the viewport. */
function isIocRangeInViewport(textNode: Text, r: IocRange): boolean {
  const range = document.createRange();
  try {
    range.setStart(textNode, r.start);
    range.setEnd(textNode, r.end);
  } catch {
    return false;
  }
  return isDomRangeInViewport(range, IOC_VIEWPORT_PAD_PX);
}

/**
 * Record IoCs for one text node as CSS highlight marks (non-destructive).
 * - `done`: every IoC in the node was considered (safe to skip for this epoch)
 * - `partial`: some ranges were outside the viewport / line window (rescan later)
 * - `capacity`: MAX_MARKS stopped the node part-way
 */
type RecordOutcome = 'done' | 'partial' | 'capacity';

function recordIocsForTextNode(textNode: Text): RecordOutcome {
  if (!supportsHighlightApi) {
    return 'done';
  }
  if (shouldSkipTextNode(textNode)) {
    return 'done';
  }
  const snapshot = textNodeSnapshot(textNode);
  // Always drop stale ranges first — even when at capacity — so edits do not linger.
  removeStaleMarksForTextNode(textNode, snapshot);
  // Length-only here — flush callers reclaim once; addMark uses ensureMarkBudget.
  if (!canAcceptMoreMarksNow()) {
    return 'capacity';
  }

  // Giant single text nodes (raw CSV / pre): extract only within the viewport's line
  // window instead of scanning the full snapshot (line-bounded, so no mid-token cuts).
  // For smaller nodes, still use the line window when available so IoC-dense <pre>
  // blocks avoid per-range getClientRects layout cost.
  const GIANT_TEXT_NODE_CHARS = 8_192;
  const isGiant = snapshot.length > GIANT_TEXT_NODE_CHARS;
  const visibleWindow = estimateVisibleCharWindow(textNode, snapshot);
  const scanText =
    isGiant && visibleWindow ? snapshot.slice(visibleWindow.lo, visibleWindow.hi) : snapshot;
  const offset = isGiant && visibleWindow ? visibleWindow.lo : 0;
  let outcome: RecordOutcome = scanText.length < snapshot.length ? 'partial' : 'done';
  const rawRanges = collectIocRanges(scanText);
  if (!rawRanges.length) {
    return outcome;
  }
  const ranges = offset > 0
    ? rawRanges.map((r) => ({ ...r, start: r.start + offset, end: r.end + offset }))
    : rawRanges;

  for (let i = 0; i < ranges.length; i++) {
    if (!canAcceptMoreMarksNow()) {
      return 'capacity';
    }
    const r = ranges[i]!;
    if (!isContentIocKindEnabled(cs.contentIocKinds, r.kind)) {
      continue;
    }
    if (hasMarkForRange(textNode, r.start, r.end, snapshot)) {
      continue;
    }
    // Cheap overlap when line→rect window mapped; otherwise per-range viewport check.
    if (visibleWindow) {
      if (r.end <= visibleWindow.lo || r.start >= visibleWindow.hi) {
        outcome = 'partial';
        continue;
      }
    } else if (!isIocRangeInViewport(textNode, r)) {
      outcome = 'partial';
      continue;
    }
    addMark({
      textNode,
      start: r.start,
      end: r.end,
      kind: r.kind,
      value: r.value,
      snapshot,
      state: resolveMarkState(r.kind, r.value),
    });
  }
  return outcome;
}

/**
 * Collect visible text nodes under `root`, including open shadow roots.
 * Closed shadows are inaccessible by design.
 */
export function collectVisibleTextNodes(
  root: Node,
  limit: number,
  hooks: ObserveScanHooks = {},
): { nodes: Text[]; hitLimit: boolean } {
  const nodes: Text[] = [];
  let hitLimit = false;

  const visit = (scope: Node | ShadowRoot): void => {
    if (nodes.length >= limit) {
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
      if (nodes.length >= limit) {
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
      if (!textMayContainIoc(cur.nodeValue || '')) {
        continue;
      }
      // Always prefer on-screen text so mutation inserts cannot fill MAX_MARKS offscreen.
      if (!isTextNodeInViewport(cur)) {
        continue;
      }
      nodes.push(cur);
    }
  };

  visit(root);
  return { nodes, hitLimit };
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
  let scannedAny = nodes.length > 0;
  for (let i = 0; i < nodes.length; i++) {
    if (!canAcceptMoreMarksNow()) {
      incomplete = true;
      break;
    }
    const node = nodes[i]!;
    const outcome = recordIocsForTextNode(node);
    if (outcome === 'capacity') {
      incomplete = true;
      break;
    }
    if (outcome === 'done') {
      scannedInEpoch.set(node, { epoch: scanEpoch, snapshot: node.nodeValue || '' });
    }
  }
  return { incomplete, hitNodeLimit: hitLimit, scannedAny };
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
