// DOM observer that scans dynamic page content and registers CSS Highlight marks.

import {
  DOMAIN_SCAN_DEBOUNCE_MS,
  MAX_MUTATION_ROOTS_PER_FLUSH,
  MAX_PENDING_MUTATION_ROOTS,
  MAX_TEXT_NODES_PER_FLUSH,
  SCROLL_SCAN_DEBOUNCE_MS,
  cs,
} from '@/content/state';
import { isTextNodeInViewport, estimateVisibleCharWindow, isDomRangeInViewport } from '@/content/badge-visibility';
import { textMayContainIoc } from '@/shared/page-ioc';
import { inlineCacheKey, shouldBlockOnPageIoc } from '@/content/page-ioc';
import { isContentIocKindEnabled } from '@/shared/page-ioc/prefs';
import {
  clearDomainDecorations,
  hideDomainPanel,
  inlineScanCacheGet,
  scheduleRepositionOpenPanelOnScroll,
} from '@/content/panel/index';
import { collectIocRanges, shouldSkipTextNode } from '@/content/content-scan';
import { isInsideOwnVtDecoration } from '@/content/own-ui';
import {
  filterConnectedRoots,
  requeueUnprocessedRoots,
  shouldRescheduleAfterCapacityBail,
} from '@/content/observe-queue';
import {
  addMark,
  canAcceptMoreMarksNow,
  reclaimMarkBudget,
  clearAllMarks,
  ensureHighlights,
  hasAnyMarkForTextNode,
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

type ScanPassResult = {
  /** Hit text-node or mark budget before finishing the root. */
  incomplete: boolean;
  /** At least one text node was considered under this root. */
  scannedAny: boolean;
};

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

/** Restart-worthy settings (kinds / lists / enable). Density/chip/theme are partial. */
function pipelineRestartSignature(): string {
  return [
    cs.contentIocBadgesEnabled ? '1' : '0',
    cs.contentIocListMode,
    cs.blacklistRules.join('\n'),
    cs.whitelistRules.join('\n'),
    `ip:${cs.contentIocKinds.ip ? 1 : 0}`,
    `domain:${cs.contentIocKinds.domain ? 1 : 0}`,
    `url:${cs.contentIocKinds.url ? 1 : 0}`,
    `file:${cs.contentIocKinds.file ? 1 : 0}`,
  ].join('|');
}

let lastPipelineSignature = '';
/** Next flush should also run a full viewport (docRoot) pass — set by scroll. */
let pendingViewportPass = false;
/** Open shadow roots already attached to the shared MutationObserver. */
const observedShadowRoots = new WeakSet<ShadowRoot>();

const OBSERVE_OPTS: MutationObserverInit = {
  childList: true,
  subtree: true,
  characterData: true,
};

/** Sync density / chip / theme without tearing down marks. */
function applyPartialAppearancePrefs(): void {
  if (document.documentElement) {
    document.documentElement.dataset.vtIocDensity = cs.contentIocDensity;
  }
  if (cs.contentIocChip === 'off') {
    hideHoverChip();
  }
  if (cs.hoverChip) {
    cs.hoverChip.setAttribute('data-vt-theme', cs.contentTheme);
  }
  if (cs.domainPanel) {
    cs.domainPanel.setAttribute('data-vt-theme', cs.contentTheme);
  }
}

function observeShadowRoot(shadow: ShadowRoot): void {
  if (!cs.observer || observedShadowRoots.has(shadow)) {
    return;
  }
  observedShadowRoots.add(shadow);
  try {
    cs.observer.observe(shadow, OBSERVE_OPTS);
  } catch {
    // Some shadows may reject observe; ignore.
  }
}

/** Discover and attach observers for open shadow roots under `scope`. */
function attachShadowObservers(scope: Node): void {
  if (!cs.observer) {
    return;
  }
  if (scope instanceof Element && scope.shadowRoot) {
    observeShadowRoot(scope.shadowRoot);
    attachShadowObservers(scope.shadowRoot);
  }
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const el = walker.currentNode;
    if (!(el instanceof Element) || isInsideOwnVtDecoration(el)) {
      continue;
    }
    if (el.shadowRoot) {
      observeShadowRoot(el.shadowRoot);
      attachShadowObservers(el.shadowRoot);
    }
  }
}

/** Record IoCs for one text node as CSS highlight marks (non-destructive). */
function recordIocsForTextNode(textNode: Text): boolean {
  if (!supportsHighlightApi) {
    return false;
  }
  if (shouldSkipTextNode(textNode)) {
    return false;
  }
  const snapshot = textNodeSnapshot(textNode);
  // Always drop stale ranges first — even when at capacity — so edits do not linger.
  removeStaleMarksForTextNode(textNode, snapshot);
  // Length-only here — flush callers reclaim once; addMark uses ensureMarkBudget.
  if (!canAcceptMoreMarksNow()) {
    return false;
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
  const rawRanges = collectIocRanges(scanText);
  if (!rawRanges.length) {
    return false;
  }
  const ranges = offset > 0
    ? rawRanges.map((r) => ({ ...r, start: r.start + offset, end: r.end + offset }))
    : rawRanges;

  let created = false;
  for (let i = 0; i < ranges.length; i++) {
    if (!canAcceptMoreMarksNow()) {
      break;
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
        continue;
      }
    } else if (!isIocRangeInViewport(textNode, r)) {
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

/**
 * Collect visible text nodes under `root`, including open shadow roots.
 * Closed shadows are inaccessible by design.
 */
function collectVisibleTextNodes(root: Node, limit: number): { nodes: Text[]; hitLimit: boolean } {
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
      observeShadowRoot(scope);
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
      if (!(cur instanceof Text) || shouldSkipTextNode(cur)) {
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
function processVisibleTextIocs(root: Node | null): ScanPassResult {
  if (!supportsHighlightApi) {
    return { incomplete: false, scannedAny: false };
  }
  pruneDetachedMarks();
  const base =
    root && (root.nodeType === Node.ELEMENT_NODE || root.nodeType === Node.DOCUMENT_FRAGMENT_NODE)
      ? root
      : document.body || document.documentElement;
  if (!base) {
    return { incomplete: false, scannedAny: false };
  }
  reclaimMarkBudget();
  const { nodes, hitLimit } = collectVisibleTextNodes(base, MAX_TEXT_NODES_PER_FLUSH);
  let incomplete = hitLimit;
  let scannedAny = nodes.length > 0;
  for (let i = 0; i < nodes.length; i++) {
    if (!canAcceptMoreMarksNow()) {
      incomplete = true;
      break;
    }
    recordIocsForTextNode(nodes[i]!);
  }
  return { incomplete, scannedAny };
}

function pruneMarksInSubtree(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    removeMarksForTextNode(node as Text);
    return;
  }
  if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (walker.currentNode instanceof Text) {
        removeMarksForTextNode(walker.currentNode);
      }
    }
    if (node instanceof Element && node.shadowRoot) {
      pruneMarksInSubtree(node.shadowRoot);
    }
  }
}

function tearDownOnPageIocIfGated(): boolean {
  if (cs.contentIocBadgesEnabled && !shouldBlockOnPageIoc()) {
    return false;
  }
  cs.pendingMutationRoots.clear();
  pendingViewportPass = false;
  if (cs.observer || cs.iocMarks.length > 0) {
    stopDomainObserver();
    clearDomainDecorations();
  }
  lastPipelineSignature = '';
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
    pendingViewportPass = false;
    return;
  }
  const docRoot = document.body || document.documentElement;
  if (!docRoot) {
    cs.pendingMutationRoots.clear();
    pendingViewportPass = false;
    return;
  }

  const wantViewport = pendingViewportPass || cs.pendingMutationRoots.size === 0;
  pendingViewportPass = false;

  if (cs.pendingMutationRoots.size === 0) {
    processVisibleTextIocs(docRoot);
    return;
  }

  const roots = filterConnectedRoots(Array.from(cs.pendingMutationRoots));
  cs.pendingMutationRoots.clear();
  const flushCount = Math.min(roots.length, MAX_MUTATION_ROOTS_PER_FLUSH);
  let i = 0;
  let scannedAny = false;
  let stoppedForCapacity = false;
  reclaimMarkBudget();

  for (; i < flushCount; i++) {
    if (!canAcceptMoreMarksNow()) {
      stoppedForCapacity = true;
      break;
    }
    const el = roots[i];
    if (!el || !el.isConnected) {
      continue;
    }
    const pass = processVisibleTextIocs(el);
    if (pass.scannedAny) {
      scannedAny = true;
    }
    if (pass.incomplete) {
      // Re-queue this root and everything after it.
      if (requeueUnprocessedRoots(cs.pendingMutationRoots, roots, i) > 0) {
        scheduleDomainScan();
      }
      if (wantViewport) {
        processVisibleTextIocs(docRoot);
      }
      return;
    }
  }

  if (i < roots.length) {
    const stillAtCapacity = stoppedForCapacity && !canAcceptMoreMarksNow();
    const reschedule = shouldRescheduleAfterCapacityBail({
      stopIndex: i,
      scannedAny,
      stillAtCapacity,
    });
    if (reschedule && requeueUnprocessedRoots(cs.pendingMutationRoots, roots, i) > 0) {
      scheduleDomainScan();
    }
  }

  // Scroll (or empty-pending) must still refresh viewport IoCs even with a backlog.
  if (wantViewport) {
    processVisibleTextIocs(docRoot);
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
    pendingViewportPass = true;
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

function queueMutationRoot(el: Element): void {
  if (isInsideOwnVtDecoration(el)) {
    return;
  }
  if (cs.pendingMutationRoots.size >= MAX_PENDING_MUTATION_ROOTS) {
    // Backlog too large to track per-element (e.g. page dumps many nodes at once):
    // drop the granular set and fall back to a single full-viewport pass on next flush.
    cs.pendingMutationRoots.clear();
    pendingViewportPass = true;
  } else {
    cs.pendingMutationRoots.add(el);
  }
  if (el.shadowRoot) {
    observeShadowRoot(el.shadowRoot);
  }
}

/** MutationObserver callback: queue changed subtrees and schedule scans. */
function onMutationForDomains(mutations: MutationRecord[]): void {
  let dirty = false;
  for (let i = 0; i < mutations.length; i++) {
    const m = mutations[i]!;
    if (isInsideOwnVtDecoration(m.target)) {
      continue;
    }
    if (m.type === 'characterData') {
      if (m.target instanceof Text) {
        const textNode = m.target;
        const hadMarks = hasAnyMarkForTextNode(textNode);
        if (hadMarks) {
          removeMarksForTextNode(textNode);
        }
        const parent = textNode.parentElement;
        if (parent && !isInsideOwnVtDecoration(parent)) {
          queueMutationRoot(parent);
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
        if (isInsideOwnVtDecoration(node)) {
          continue;
        }
        if (node.nodeType === Node.ELEMENT_NODE) {
          queueMutationRoot(node as Element);
          attachShadowObservers(node);
          dirty = true;
        } else if (node.nodeType === Node.TEXT_NODE && node.parentElement) {
          if (isInsideOwnVtDecoration(node.parentElement)) {
            continue;
          }
          queueMutationRoot(node.parentElement);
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
  pendingViewportPass = false;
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
  pendingViewportPass = false;
  cancelScheduledDomainScan();
  ensureHighlights();
  const docRoot = document.body || document.documentElement;
  processVisibleTextIocs(docRoot);
  cs.observer = new MutationObserver(onMutationForDomains);
  const observeTarget = document.documentElement || document.body;
  if (observeTarget) {
    cs.observer.observe(observeTarget, OBSERVE_OPTS);
  }
  if (docRoot) {
    attachShadowObservers(docRoot);
  }
  lastPipelineSignature = pipelineRestartSignature();
}

/** Start or stop observer based on settings; avoid full restart for density/chip/theme. */
export function applyContentIocSettings(): void {
  if (!cs.contentIocBadgesEnabled || shouldBlockOnPageIoc()) {
    stopDomainObserver();
    clearDomainDecorations();
    lastPipelineSignature = '';
    return;
  }
  if (!supportsHighlightApi) {
    stopDomainObserver();
    clearDomainDecorations();
    lastPipelineSignature = '';
    return;
  }

  const nextSig = pipelineRestartSignature();
  const observerRunning = !!cs.observer;
  if (observerRunning && nextSig === lastPipelineSignature) {
    applyPartialAppearancePrefs();
    return;
  }

  stopDomainObserver();
  clearAllMarks();
  hideHoverChip();
  applyPartialAppearancePrefs();
  startDomainObserver();
}

/** Re-evaluate gate after in-page (SPA) URL changes. */
function onPageUrlMaybeChanged(): void {
  // Force restart signature mismatch so list gate re-evaluates for new URL.
  lastPipelineSignature = '';
  applyContentIocSettings();
}

let historyHooksBound = false;
let uiListenersBound = false;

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
  if (uiListenersBound) {
    return;
  }
  uiListenersBound = true;
  registerHoverChipListeners();
  patchHistoryNavigationHooks();

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') {
      return;
    }
    const panelOpen = Boolean(cs.domainPanel && !cs.domainPanel.hidden);
    const chipOpen = Boolean(cs.hoverChip && !cs.hoverChip.hidden);
    if (!panelOpen && !chipOpen) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    hideDomainPanel();
    hideHoverChip();
  });

  window.addEventListener('resize', scheduleRepositionOpenPanelOnScroll);
  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener('resize', scheduleRepositionOpenPanelOnScroll);
    vv.addEventListener('scroll', scheduleRepositionOpenPanelOnScroll);
  }

  // Single capture-phase scroll handler (chip hide + panel reposition + rescan).
  document.addEventListener(
    'scroll',
    () => {
      scheduleRepositionOpenPanelOnScroll();
      hideHoverChip();
      scheduleScrollDomainScan();
    },
    { capture: true, passive: true },
  );

  document.addEventListener(
    'click',
    (e) => {
      if (!cs.domainPanel || cs.domainPanel.hidden) {
        return;
      }
      const t = e.target;
      if (t instanceof Node && isInsideOwnVtDecoration(t)) {
        return;
      }
      hideDomainPanel();
    },
    true,
  );
}
