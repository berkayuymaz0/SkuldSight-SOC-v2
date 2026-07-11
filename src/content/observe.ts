// DOM observer that scans dynamic page content and registers CSS Highlight marks.

import {
  DOMAIN_SCAN_DEBOUNCE_MS,
  HOVER_CHIP_ATTR,
  MAX_MUTATION_ROOTS_PER_FLUSH,
  MAX_TEXT_NODES_PER_FLUSH,
  OVERLAY_ATTR,
  SCROLL_SCAN_DEBOUNCE_MS,
  cs,
} from '@/content/state';
import { isTextNodeInViewport, estimateVisibleCharWindow, isDomRangeInViewport } from '@/content/badge-visibility';
import { textMayContainIoc } from '@/core/ioc/extract/registry';
import { inlineCacheKey, shouldBlockOnPageIoc } from '@/content/page-ioc';
import { isContentIocKindEnabled } from '@/content/page-ioc-prefs';
import { clearDomainDecorations, hideDomainPanel } from '@/content/panel/index';
import { collectIocRanges, shouldSkipTextNode } from '@/content/content-scan';
import {
  addMark,
  canAcceptMoreMarksNow,
  clearAllMarks,
  ensureHighlights,
  hasMarkForRange,
  pruneDetachedMarks,
  registerHoverChipListeners,
  removeMarksForTextNode,
  removeStaleMarksForTextNode,
  supportsHighlightApi,
  hideHoverChip,
} from '@/content/highlight';
import { payloadToBadgeRisk } from '@/content/content-utils';
import type { IocRange } from '@/content/state';

function textNodeSnapshot(textNode: Text): string {
  return String(textNode.nodeValue || '');
}

function isInCodeBlock(textNode: Text): boolean {
  return !!textNode.parentElement?.closest('code, pre');
}

function resolveMarkState(
  kind: IocRange['kind'],
  value: string,
): 'pending' | 'clean' | 'suspicious' | 'malicious' | 'unknown' {
  const cached = cs.inlineScanCache.get(inlineCacheKey(kind, value));
  if (!cached?.ok) {
    return 'pending';
  }
  return payloadToBadgeRisk(cached);
}

function rangeOverlapsWindow(r: IocRange, lo: number, hi: number): boolean {
  return r.end > lo && r.start < hi;
}

/** True when this IoC range currently intersects the viewport. */
function isIocRangeInViewport(textNode: Text, r: IocRange): boolean {
  const range = document.createRange();
  try {
    range.setStart(textNode, r.start);
    range.setEnd(textNode, r.end);
  } catch {
    return false;
  }
  return isDomRangeInViewport(range, 40);
}

/** Record IoCs for one text node as CSS highlight marks (non-destructive). */
function recordIocsForTextNode(textNode: Text): boolean {
  if (!supportsHighlightApi) {
    return false;
  }
  if (shouldSkipTextNode(textNode)) {
    return false;
  }
  // Free offscreen slots only when at capacity (avoids scroll thrash under budget).
  if (!canAcceptMoreMarksNow()) {
    return false;
  }
  const snapshot = textNodeSnapshot(textNode);
  removeStaleMarksForTextNode(textNode, snapshot);
  const ranges = collectIocRanges(snapshot);
  if (!ranges.length) {
    return false;
  }

  // Giant single text nodes (raw CSV / pre): only consider viewport char window.
  const visibleWindow = estimateVisibleCharWindow(textNode, snapshot);
  let created = false;
  for (let i = 0; i < ranges.length; i++) {
    if (!canAcceptMoreMarksNow()) {
      break;
    }
    const r = ranges[i]!;
    if (!isContentIocKindEnabled(cs.contentIocKinds, r.kind)) {
      continue;
    }
    if (visibleWindow && !rangeOverlapsWindow(r, visibleWindow.lo, visibleWindow.hi)) {
      continue;
    }
    if (hasMarkForRange(textNode, r.start, r.end, snapshot)) {
      continue;
    }
    // When line→rect mapping failed, fall back to per-range viewport check so
    // we still prefer on-screen IoCs instead of only the first MAX_MARKS.
    if (!visibleWindow && !isIocRangeInViewport(textNode, r)) {
      continue;
    }
    const mark = addMark({
      textNode,
      start: r.start,
      end: r.end,
      kind: r.kind,
      value: r.value,
      snapshot,
      state: resolveMarkState(r.kind, r.value),
    });
    if (mark) {
      created = true;
    }
  }
  return created;
}

/** Scan visible text nodes under root and add highlight marks. */
function processVisibleTextIocs(root: Node | null): void {
  if (!supportsHighlightApi) {
    return;
  }
  pruneDetachedMarks();
  const base =
    root && root.nodeType === Node.ELEMENT_NODE
      ? (root as Element)
      : document.body || document.documentElement;
  if (!base) {
    return;
  }
  const docRoot = document.body || document.documentElement;
  const viewportOnlyScan = base === docRoot;
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    if (nodes.length >= MAX_TEXT_NODES_PER_FLUSH) {
      break;
    }
    const n = walker.currentNode;
    if (!(n instanceof Text) || shouldSkipTextNode(n)) {
      continue;
    }
    if (!textMayContainIoc(n.nodeValue || '')) {
      continue;
    }
    if (viewportOnlyScan && !isTextNodeInViewport(n)) {
      continue;
    }
    if (!viewportOnlyScan && isInCodeBlock(n) && !isTextNodeInViewport(n)) {
      continue;
    }
    nodes.push(n);
  }
  for (let i = 0; i < nodes.length; i++) {
    if (!canAcceptMoreMarksNow()) {
      break;
    }
    recordIocsForTextNode(nodes[i]!);
  }
}

function pruneMarksInSubtree(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    removeMarksForTextNode(node as Text);
    return;
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (walker.currentNode instanceof Text) {
        removeMarksForTextNode(walker.currentNode);
      }
    }
  }
}

function tearDownOnPageIocIfGated(): boolean {
  if (cs.contentIocBadgesEnabled && !shouldBlockOnPageIoc()) {
    return false;
  }
  cs.pendingMutationRoots.clear();
  if (cs.observer || cs.iocMarks.length > 0) {
    stopDomainObserver();
    clearDomainDecorations();
  }
  return true;
}

/** Flush queued mutation roots; defer remaining roots to next cycle on cap. */
function flushPendingDomainScan(): void {
  cs.domainScanDebounceTimer = null;
  if (tearDownOnPageIocIfGated()) {
    return;
  }
  if (!supportsHighlightApi) {
    cs.pendingMutationRoots.clear();
    return;
  }
  const docRoot = document.body || document.documentElement;
  if (!docRoot) {
    cs.pendingMutationRoots.clear();
    return;
  }
  if (cs.pendingMutationRoots.size === 0) {
    processVisibleTextIocs(docRoot);
    return;
  }
  const roots = Array.from(cs.pendingMutationRoots);
  cs.pendingMutationRoots.clear();
  const flushCount = Math.min(roots.length, MAX_MUTATION_ROOTS_PER_FLUSH);
  for (let i = 0; i < flushCount; i++) {
    if (!canAcceptMoreMarksNow()) {
      break;
    }
    const el = roots[i];
    if (!el || el.nodeType !== Node.ELEMENT_NODE || !el.isConnected) {
      continue;
    }
    if (!docRoot.contains(el)) {
      continue;
    }
    processVisibleTextIocs(el);
  }
  if (roots.length > flushCount) {
    for (let i = flushCount; i < roots.length; i++) {
      cs.pendingMutationRoots.add(roots[i]!);
    }
    scheduleDomainScan();
  }
}

/** Cancel scheduled debounce and idle-callback scans. */
export function cancelScheduledDomainScan(): void {
  if (cs.domainScanDebounceTimer !== null) {
    window.clearTimeout(cs.domainScanDebounceTimer);
    cs.domainScanDebounceTimer = null;
  }
  if (cs.domainScanIdleId !== null && typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(cs.domainScanIdleId);
    cs.domainScanIdleId = null;
  }
}

/** Debounced domain rescan during scroll (less frequent than sync). */
function scheduleScrollDomainScan(): void {
  if (tearDownOnPageIocIfGated()) {
    return;
  }
  if (cs.scrollScanDebounceTimer !== null) {
    window.clearTimeout(cs.scrollScanDebounceTimer);
  }
  cs.scrollScanDebounceTimer = window.setTimeout(() => {
    cs.scrollScanDebounceTimer = null;
    scheduleDomainScan();
  }, SCROLL_SCAN_DEBOUNCE_MS);
}

function cancelScrollScanDebounce(): void {
  if (cs.scrollScanDebounceTimer !== null) {
    window.clearTimeout(cs.scrollScanDebounceTimer);
    cs.scrollScanDebounceTimer = null;
  }
}

/** Defer IoC scanning after DOM changes via idle callback or timeout. */
function scheduleDomainScan(): void {
  if (tearDownOnPageIocIfGated()) {
    return;
  }
  cancelScheduledDomainScan();
  const run = () => {
    cs.domainScanDebounceTimer = null;
    cs.domainScanIdleId = null;
    flushPendingDomainScan();
  };
  if (typeof requestIdleCallback === 'function') {
    cs.domainScanIdleId = window.requestIdleCallback(run, {
      timeout: DOMAIN_SCAN_DEBOUNCE_MS + 50,
    });
    return;
  }
  cs.domainScanDebounceTimer = window.setTimeout(run, DOMAIN_SCAN_DEBOUNCE_MS);
}

function isOwnVtDecoration(node: Node): boolean {
  if (!(node instanceof Element) || !node.hasAttribute) {
    return false;
  }
  return (
    node.hasAttribute(OVERLAY_ATTR) ||
    node.hasAttribute(HOVER_CHIP_ATTR) ||
    node.getAttribute('data-vt-domain-panel') === '1'
  );
}

/** MutationObserver callback: queue changed subtrees and schedule scans. */
function onMutationForDomains(mutations: MutationRecord[]): void {
  let dirty = false;
  for (let i = 0; i < mutations.length; i++) {
    const m = mutations[i]!;
    if (m.target instanceof Element && isOwnVtDecoration(m.target)) {
      continue;
    }
    if (m.type === 'characterData') {
      if (m.target instanceof Text) {
        const textNode = m.target;
        const hadMarks = cs.iocMarks.some((mark) => mark.textNode === textNode);
        if (hadMarks) {
          removeMarksForTextNode(textNode);
        }
        const parent = textNode.parentElement;
        if (parent && !isOwnVtDecoration(parent)) {
          cs.pendingMutationRoots.add(parent);
          dirty = true;
        }
      }
      continue;
    }
    if (m.type === 'childList') {
      if (m.removedNodes && m.removedNodes.length > 0) {
        for (let j = 0; j < m.removedNodes.length; j++) {
          pruneMarksInSubtree(m.removedNodes[j]!);
        }
      }
      if (!m.addedNodes || m.addedNodes.length === 0) {
        continue;
      }
      for (let j = 0; j < m.addedNodes.length; j++) {
        const node = m.addedNodes[j]!;
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (isOwnVtDecoration(node)) {
            continue;
          }
          cs.pendingMutationRoots.add(node as Element);
          dirty = true;
        } else if (node.nodeType === Node.TEXT_NODE && node.parentElement) {
          if (isOwnVtDecoration(node.parentElement)) {
            continue;
          }
          cs.pendingMutationRoots.add(node.parentElement);
          dirty = true;
        }
      }
    }
  }
  if (dirty) {
    scheduleDomainScan();
  }
}

/** Stop MutationObserver and clear pending scan state. */
export function stopDomainObserver(): void {
  cancelScheduledDomainScan();
  cancelScrollScanDebounce();
  hideHoverChip();
  cs.pendingMutationRoots.clear();
  if (!cs.observer) {
    return;
  }
  cs.observer.disconnect();
  cs.observer = null;
}

/** Scan current page text and start observing DOM changes. */
export function startDomainObserver(): void {
  if (cs.observer || !cs.contentIocBadgesEnabled || shouldBlockOnPageIoc()) {
    return;
  }
  if (!supportsHighlightApi) {
    // Highlight API unavailable: on-page marking disabled; context-menu scan still works.
    return;
  }
  cs.pendingMutationRoots.clear();
  cancelScheduledDomainScan();
  ensureHighlights();
  const docRoot = document.body || document.documentElement;
  processVisibleTextIocs(docRoot);
  cs.observer = new MutationObserver(onMutationForDomains);
  cs.observer.observe(document.documentElement || document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}

/** Start or stop observer based on settings and blacklist state. */
export function applyContentIocSettings(): void {
  if (!cs.contentIocBadgesEnabled || shouldBlockOnPageIoc()) {
    stopDomainObserver();
    clearDomainDecorations();
    return;
  }
  if (!supportsHighlightApi) {
    stopDomainObserver();
    clearDomainDecorations();
    return;
  }
  // Restart so kind / density / chip preference changes take effect immediately.
  stopDomainObserver();
  clearAllMarks();
  hideHoverChip();
  if (cs.contentIocChip === 'off') {
    // Chip disabled — marks still paint; scan via context menu / panel only.
  }
  startDomainObserver();
}

/** Re-evaluate gate after in-page (SPA) URL changes. */
function onPageUrlMaybeChanged(): void {
  applyContentIocSettings();
}

let historyHooksBound = false;

function patchHistoryNavigationHooks(): void {
  if (historyHooksBound) {
    return;
  }
  historyHooksBound = true;
  const wrap = (method: 'pushState' | 'replaceState') => {
    const original = history[method].bind(history);
    history[method] = ((...args: Parameters<History['pushState']>) => {
      const result = original(...args);
      onPageUrlMaybeChanged();
      return result;
    }) as History['pushState'];
  };
  wrap('pushState');
  wrap('replaceState');
  window.addEventListener('popstate', onPageUrlMaybeChanged);
  window.addEventListener('hashchange', onPageUrlMaybeChanged);
}

/** Register global listeners for panel close, hover chip, and scroll rescan. */
export function registerContentUiListeners(): void {
  registerHoverChipListeners();
  patchHistoryNavigationHooks();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideDomainPanel();
      hideHoverChip();
    }
  });

  document.addEventListener(
    'scroll',
    () => {
      hideDomainPanel();
      scheduleScrollDomainScan();
    },
    true,
  );

  document.addEventListener(
    'click',
    (e) => {
      if (!cs.domainPanel || cs.domainPanel.hidden) {
        return;
      }
      const t = e.target;
      if (!(t instanceof Element)) {
        return;
      }
      if (
        t.closest('[data-vt-domain-panel="1"]') ||
        t.closest(`[${HOVER_CHIP_ATTR}="1"]`)
      ) {
        return;
      }
      hideDomainPanel();
    },
    true,
  );
}

