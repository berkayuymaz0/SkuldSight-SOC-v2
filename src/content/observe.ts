// DOM observer lifecycle — MutationObserver, settings restart, scroll (Wave 5).
// Scan-pass (viewport IoC walk + marks) lives in observe-scan.ts.

import {
  DOMAIN_SCAN_IDLE_TIMEOUT_SLACK_MS,
  MAX_MUTATION_ROOTS_PER_FLUSH,
  MAX_PENDING_MUTATION_ROOTS,
  SCROLL_SCAN_DEBOUNCE_MS,
  cs,
} from '@/content/state';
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
  processVisibleTextIocs,
  pruneMarksInSubtree,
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
    processVisibleTextIocs(docRoot, scanHooks);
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
  const delay = domainScanDebounceMs(
    cs.pendingMutationRoots.size,
    pendingViewportPass,
  );
  const run = () => {
    cs.domainScanDebounceTimer = null;
    cs.domainScanIdleId = null;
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
  processVisibleTextIocs(docRoot, scanHooks);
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
  // Full decoration clear (marks + panel + port) so restart does not orphan a live scan UI.
  clearDomainDecorations();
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
