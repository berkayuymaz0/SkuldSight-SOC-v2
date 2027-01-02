// DOM observer lifecycle — MutationObserver, settings restart, scroll (Wave 5).
// Scan-pass (viewport IoC walk + marks) lives in observe-scan.ts.

import {
  DOMAIN_SCAN_IDLE_TIMEOUT_SLACK_MS,
  MAX_MUTATION_ROOTS_PER_FLUSH,
  MAX_PENDING_MUTATION_ROOTS,
  SCROLL_SCAN_DEBOUNCE_MS,
  cs,
} from '@/content/state';
import { nearestText, textsTouch } from '@/content/text-runs';
import { domainScanDebounceMs } from '@/content/observe-debounce';
import { shouldBlockOnPageIoc } from '@/content/page-ioc';
import {
  clearDomainDecorations,
  hideDomainPanel,
  scheduleRepositionOpenPanelOnScroll,
} from '@/content/panel/index';
import { isInsideOwnVtDecoration } from '@/content/own-ui';
import {
  filterConnectedRoots,
  requeueUnprocessedRoots,
  shouldRescheduleAfterCapacityBail,
} from '@/content/observe-queue';
import {
  canAcceptMoreMarksNow,
  reclaimMarkBudget,
  ensureHighlights,
  hasAnyMarkForTextNode,
  registerHoverChipListeners,
  removeMarksForTextNode,
  supportsHighlightApi,
  hideHoverChip,
} from '@/content/highlight';
import {
  bumpScanEpoch,
  forgetScannedText,
  processVisibleTextIocs,
  pruneMarksInSubtree,
  type ScanPassResult,
} from '@/content/observe-scan';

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
    `cve:${cs.contentIocKinds.cve ? 1 : 0}`,
  ].join('|');
}

let lastPipelineSignature = '';
/** Next flush should also run a full viewport (docRoot) pass — set by scroll. */
let pendingViewportPass = false;
/** Open shadow roots already attached to the shared MutationObserver. */
let observedShadowRoots = new WeakSet<ShadowRoot>();

/**
 * Attributes that commonly reveal hidden text without inserting nodes (accordions,
 * tabs, "show more", <details open>). data-* and our own attributes are not listed.
 */
export const REVEAL_ATTRIBUTES = ['class', 'style', 'hidden', 'open', 'aria-expanded'] as const;

const OBSERVE_OPTS: MutationObserverInit = {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: [...REVEAL_ATTRIBUTES],
};

/**
 * Upper bound on how long continuous mutations (e.g. a rAF-driven style animation)
 * may keep postponing a scheduled scan.
 */
export const DOMAIN_SCAN_MAX_WAIT_MS = 1_000;
let scanFirstScheduledAt: number | null = null;

/**
 * A viewport pass that stopped at the text-node limit resumes on the next flush:
 * nodes scanned in this epoch are skipped, so each pass makes progress.
 */
function continueViewportPassIfNeeded(pass: ScanPassResult): void {
  if (pass.hitNodeLimit && canAcceptMoreMarksNow()) {
    pendingViewportPass = true;
    scheduleDomainScan();
  }
}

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

const scanHooks = { onShadowRoot: observeShadowRoot };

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

  // Viewport pass already walks all on-screen text under docRoot — skip per-root
  // scans that would double-walk the same visible nodes.
  if (wantViewport) {
    cs.pendingMutationRoots.clear();
    continueViewportPassIfNeeded(processVisibleTextIocs(docRoot, scanHooks));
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
    const pass = processVisibleTextIocs(el, scanHooks);
    if (pass.scannedAny) {
      scannedAny = true;
    }
    if (pass.incomplete) {
      // Re-queue this root and everything after it.
      if (requeueUnprocessedRoots(cs.pendingMutationRoots, roots, i) > 0) {
        scheduleDomainScan();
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
}

/** Cancel scheduled debounce and idle-callback scans. */
export function cancelScheduledDomainScan(): void {
  scanFirstScheduledAt = null;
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
    // New visible window: nodes scanned at the previous position are eligible again.
    bumpScanEpoch();
    pendingViewportPass = true;
    // Scrolling already waited for the page to settle.
    scheduleDomainScan(0);
  }, SCROLL_SCAN_DEBOUNCE_MS);
}

function cancelScrollScanDebounce(): void {
  if (cs.scrollScanDebounceTimer !== null) {
    window.clearTimeout(cs.scrollScanDebounceTimer);
    cs.scrollScanDebounceTimer = null;
  }
}

/** Defer IoC scanning after DOM changes via idle callback or timeout. */
function scheduleDomainScan(delayMs?: number): void {
  if (tearDownOnPageIocIfGated()) {
    return;
  }
  const now = Date.now();
  if (
    scanFirstScheduledAt !== null &&
    (cs.domainScanDebounceTimer !== null || cs.domainScanIdleId !== null) &&
    now - scanFirstScheduledAt >= DOMAIN_SCAN_MAX_WAIT_MS
  ) {
    // Continuous mutations: let the pending scan fire instead of postponing it forever.
    return;
  }
  const firstAt = scanFirstScheduledAt ?? now;
  cancelScheduledDomainScan();
  scanFirstScheduledAt = firstAt;
  const delay =
    delayMs ?? domainScanDebounceMs(cs.pendingMutationRoots.size, pendingViewportPass);
  const run = () => {
    cs.domainScanDebounceTimer = null;
    cs.domainScanIdleId = null;
    scanFirstScheduledAt = null;
    flushPendingDomainScan();
  };
  // Always honor minimum debounce; optionally flush during idle after delay.
  cs.domainScanDebounceTimer = window.setTimeout(() => {
    cs.domainScanDebounceTimer = null;
    if (typeof requestIdleCallback === 'function') {
      cs.domainScanIdleId = window.requestIdleCallback(run, {
        timeout: DOMAIN_SCAN_IDLE_TIMEOUT_SLACK_MS,
      });
      return;
    }
    run();
  }, delay);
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

function lastDescendant(node: Node): Node {
  let n = node;
  while (n.lastChild) {
    n = n.lastChild;
  }
  return n;
}

/**
 * Text on both sides of a change can now form a different IoC with what lies between
 * (`example.org` after `evil[.]` was inserted before it), so it is scanned again.
 */
function queueTextNeighbours(m: MutationRecord): boolean {
  if (!m.target.isConnected) {
    return false;
  }
  let before: Text | null;
  let after: Text | null;
  if (m.type === 'characterData') {
    before = nearestText(m.target, true);
    after = nearestText(m.target, false);
  } else {
    const previous = m.previousSibling?.isConnected ? lastDescendant(m.previousSibling) : null;
    const next = m.nextSibling?.isConnected ? m.nextSibling : null;
    before = previous instanceof Text ? previous : nearestText(previous ?? m.target, true);
    after = next instanceof Text ? next : nearestText(next ?? lastDescendant(m.target), false);
  }
  let queued = false;
  for (const [node, touches] of [
    [before, before && textsTouch(before.data, '')],
    [after, after && textsTouch('', after.data)],
  ] as const) {
    if (node && touches && node.parentElement && !isInsideOwnVtDecoration(node)) {
      forgetScannedText(node);
      queueMutationRoot(node.parentElement);
      queued = true;
    }
  }
  return queued;
}

/** MutationObserver callback: queue changed subtrees and schedule scans. */
function onMutationForDomains(mutations: MutationRecord[]): void {
  // Navigation API is the primary SPA signal; this catches browsers/frames without it.
  checkPageUrlChanged();
  let dirty = false;
  for (let i = 0; i < mutations.length; i++) {
    const m = mutations[i]!;
    if (isInsideOwnVtDecoration(m.target)) {
      continue;
    }
    if (m.type === 'attributes') {
      // Class/style/hidden/open toggles can reveal text without inserting nodes.
      if (m.target instanceof Element) {
        queueMutationRoot(m.target);
        dirty = true;
      }
      continue;
    }
    if (m.type === 'characterData') {
      if (m.target instanceof Text) {
        const textNode = m.target;
        const hadMarks = hasAnyMarkForTextNode(textNode);
        if (hadMarks) {
          removeMarksForTextNode(textNode);
        }
        // The text may be back to what was scanned before; its marks are gone all the same.
        forgetScannedText(textNode);
        const parent = textNode.parentElement;
        if (parent && !isInsideOwnVtDecoration(parent)) {
          queueMutationRoot(parent);
          dirty = true;
        }
        dirty = queueTextNeighbours(m) || dirty;
      }
      continue;
    }
    if (m.type === 'childList') {
      if (m.removedNodes && m.removedNodes.length > 0) {
        for (let j = 0; j < m.removedNodes.length; j++) {
          pruneMarksInSubtree(m.removedNodes[j]!);
        }
      }
      dirty = queueTextNeighbours(m) || dirty;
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
  observedShadowRoots = new WeakSet();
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
  bumpScanEpoch();
  lastSeenHref = String(location.href || '');
  const docRoot = document.body || document.documentElement;
  const firstPass = processVisibleTextIocs(docRoot, scanHooks);
  cs.observer = new MutationObserver(onMutationForDomains);
  const observeTarget = document.documentElement || document.body;
  if (observeTarget) {
    cs.observer.observe(observeTarget, OBSERVE_OPTS);
  }
  if (docRoot) {
    attachShadowObservers(docRoot);
  }
  lastPipelineSignature = pipelineRestartSignature();
  continueViewportPassIfNeeded(firstPass);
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
  // Full decoration clear (marks + panel + port) so restart does not orphan a live scan UI.
  clearDomainDecorations();
  applyPartialAppearancePrefs();
  startDomainObserver();
}

let lastSeenHref = '';

/**
 * Re-evaluate the URL list gate after in-page (SPA) navigation. Only acts when the
 * href really changed (replaceState with the same URL is common), and lets
 * applyContentIocSettings decide: blocked → tear down, newly allowed → start,
 * still allowed → keep existing marks (new content arrives via mutations).
 */
function checkPageUrlChanged(): void {
  const href = String(location.href || '');
  if (href === lastSeenHref) {
    return;
  }
  lastSeenHref = href;
  applyContentIocSettings();
}

let historyHooksBound = false;
let uiListenersBound = false;

type NavigationLike = EventTarget & { currentEntry?: unknown };

/**
 * Content scripts run in an isolated world: wrapping history.pushState here never
 * sees the page's own calls. The Navigation API's `currententrychange` is a DOM
 * event, so it reaches isolated-world listeners for pushState/replaceState/traversal.
 */
function bindPageNavigationListeners(): void {
  if (historyHooksBound) {
    return;
  }
  historyHooksBound = true;
  lastSeenHref = String(location.href || '');
  const nav = (window as Window & { navigation?: NavigationLike }).navigation;
  if (nav && typeof nav.addEventListener === 'function') {
    nav.addEventListener('currententrychange', checkPageUrlChanged);
    return;
  }
  window.addEventListener('popstate', checkPageUrlChanged);
  window.addEventListener('hashchange', checkPageUrlChanged);
}

/** Register global listeners for panel close, hover chip, and scroll rescan. */
export function registerContentUiListeners(): void {
  if (uiListenersBound) {
    return;
  }
  uiListenersBound = true;
  registerHoverChipListeners();
  bindPageNavigationListeners();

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
  // A resize changes the visible window just like a scroll does.
  window.addEventListener('resize', scheduleScrollDomainScan, { passive: true });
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
