// DOM observer that scans dynamic page content and renders overlay badges.

import {
  DOMAIN_BTN_ATTR,
  DOMAIN_SCAN_DEBOUNCE_MS,
  HASH_BTN_ATTR,
  IP_BTN_ATTR,
  MAX_MUTATION_ROOTS_PER_FLUSH,
  MAX_TEXT_NODES_PER_FLUSH,
  OVERLAY_ATTR,
  SCROLL_SCAN_DEBOUNCE_MS,
  URL_BTN_ATTR,
  cs,
  reclaimBadgeBudget,
  pruneDetachedHits,
  pruneHiddenHits,
  canAcceptMoreBadgesNow,
  removeHit,
  removeHitsForTextNode,
  type IocHit,
} from '@/content/state';
import {
  beginVisibilityStyleCache,
  endVisibilityStyleCache,
  isAnchorRenderable,
  isTextNodeInViewport,
  setBadgeVisible,
} from '@/content/badge-visibility';
import { textMayContainIoc } from '@/core/ioc/extract/registry';
import { ensureOverlayRoot, isCurrentPageBlacklisted } from '@/content/page-ioc';
import { clearDomainDecorations, hideDomainPanel } from '@/content/panel/index';
import {
  collectIocRanges,
  createBadgeForRange,
  shouldSkipTextNode,
} from '@/content/content-scan';

function textNodeSnapshot(textNode: Text): string {
  return String(textNode.nodeValue || '');
}

function hasHitForRange(textNode: Text, start: number, end: number, snapshot: string): boolean {
  for (let i = 0; i < cs.iocHits.length; i++) {
    const hit = cs.iocHits[i]!;
    if (
      hit.textNode === textNode &&
      hit.start === start &&
      hit.end === end &&
      hit.snapshot === snapshot
    ) {
      return true;
    }
  }
  return false;
}

function removeStaleHitsForTextNode(textNode: Text, snapshot: string): void {
  for (let i = cs.iocHits.length - 1; i >= 0; i--) {
    const hit = cs.iocHits[i]!;
    if (hit.textNode === textNode && hit.snapshot !== snapshot) {
      removeHit(hit);
    }
  }
}

function isInCodeBlock(textNode: Text): boolean {
  return !!textNode.parentElement?.closest('code, pre');
}

/** Pick the first non-empty client rect that can host an overlay badge. */
export function pickFirstRenderableRect(
  textNode: Text,
  rects: ArrayLike<DOMRect>,
): DOMRect | null {
  for (let i = 0; i < rects.length; i++) {
    const candidate = rects[i]!;
    if (candidate.width === 0 && candidate.height === 0) {
      continue;
    }
    if (isAnchorRenderable(textNode, candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Align one overlay badge to Range rect and hide it if not renderable. */
function positionBadge(hit: IocHit): boolean {
  const { textNode, start, end, badge } = hit;
  if (!textNode.isConnected) {
    removeHit(hit);
    return false;
  }
  const text = String(textNode.nodeValue || '');
  if (start < 0 || end > text.length || start >= end) {
    removeHit(hit);
    return false;
  }
  const range = document.createRange();
  try {
    range.setStart(textNode, start);
    range.setEnd(textNode, end);
  } catch {
    removeHit(hit);
    return false;
  }
  const rects = range.getClientRects();
  if (!rects.length) {
    setBadgeVisible(badge, false);
    return false;
  }
  const renderRect = pickFirstRenderableRect(textNode, rects);
  if (!renderRect) {
    setBadgeVisible(badge, false);
    return false;
  }
  badge.style.left = `${renderRect.right + 2}px`;
  badge.style.top = `${renderRect.top}px`;
  setBadgeVisible(badge, true);
  return true;
}

function cancelBadgeSyncRaf(): void {
  if (cs.badgeSyncRafId !== null) {
    window.cancelAnimationFrame(cs.badgeSyncRafId);
    cs.badgeSyncRafId = null;
  }
}

function syncAllBadges(): void {
  if (!cs.contentIocBadgesEnabled) {
    return;
  }
  // Reclaim during the coalesced sync tick so scroll does not pay O(n) prune per event.
  reclaimBadgeBudget();
  beginVisibilityStyleCache();
  try {
    for (let i = cs.iocHits.length - 1; i >= 0; i--) {
      positionBadge(cs.iocHits[i]!);
    }
  } finally {
    endVisibilityStyleCache();
  }
}

/** Schedule badge position/visibility sync in animation frame. */
export function scheduleBadgeSync(): void {
  if (!cs.contentIocBadgesEnabled || cs.iocHits.length === 0) {
    return;
  }
  if (cs.badgeSyncRafId !== null) {
    window.cancelAnimationFrame(cs.badgeSyncRafId);
  }
  cs.badgeSyncRafId = window.requestAnimationFrame(() => {
    cs.badgeSyncRafId = null;
    syncAllBadges();
  });
}

function pruneHitsInSubtree(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    removeHitsForTextNode(node as Text);
    return;
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (walker.currentNode instanceof Text) {
        removeHitsForTextNode(walker.currentNode);
      }
    }
  }
}

/** Record IoCs for one text node as overlay hits, without mutating page text. */
function recordIocsForTextNode(textNode: Text): boolean {
  if (!canAcceptMoreBadgesNow()) {
    return false;
  }
  if (shouldSkipTextNode(textNode)) {
    return false;
  }
  const snapshot = textNodeSnapshot(textNode);
  removeStaleHitsForTextNode(textNode, snapshot);
  const ranges = collectIocRanges(snapshot);
  if (!ranges.length) {
    return false;
  }
  const overlay = ensureOverlayRoot();
  let created = false;
  for (let i = 0; i < ranges.length; i++) {
    if (!canAcceptMoreBadgesNow()) {
      break;
    }
    const r = ranges[i]!;
    if (hasHitForRange(textNode, r.start, r.end, snapshot)) {
      continue;
    }
    const btn = createBadgeForRange(r);
    if (!btn) {
      continue;
    }
    overlay.appendChild(btn);
    const hit: IocHit = {
      textNode,
      start: r.start,
      end: r.end,
      kind: r.kind,
      value: r.value,
      badge: btn,
      snapshot,
    };
    cs.iocHits.push(hit);
    positionBadge(hit);
    created = true;
  }
  return created;
}

/** Scan visible text nodes under root and add overlay IoC badges. */
function processVisibleTextIocs(root: Node | null): void {
  pruneDetachedHits();
  pruneHiddenHits();
  const base =
    root && root.nodeType === Node.ELEMENT_NODE
      ? (root as Element)
      : document.body || document.documentElement;
  if (!base) {
    return;
  }
  if (cs.overlayRoot && (base === cs.overlayRoot || cs.overlayRoot.contains(base))) {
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
    if (!canAcceptMoreBadgesNow()) {
      break;
    }
    recordIocsForTextNode(nodes[i]!);
  }
}

/** Flush queued mutation roots; defer remaining roots to next cycle on cap. */
function flushPendingDomainScan(): void {
  cs.domainScanDebounceTimer = null;
  if (!cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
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
    scheduleBadgeSync();
    return;
  }
  const roots = Array.from(cs.pendingMutationRoots);
  cs.pendingMutationRoots.clear();
  const flushCount = Math.min(roots.length, MAX_MUTATION_ROOTS_PER_FLUSH);
  for (let i = 0; i < flushCount; i++) {
    if (!canAcceptMoreBadgesNow()) {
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
  scheduleBadgeSync();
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
  if (!cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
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
  if (!cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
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

function isInsideOverlay(node: Node): boolean {
  if (!cs.overlayRoot) {
    return false;
  }
  return node === cs.overlayRoot || cs.overlayRoot.contains(node);
}

/** Returns whether node belongs to extension-owned overlay decorations. */
function isOwnVtDecoration(node: Node): boolean {
  if (isInsideOverlay(node)) {
    return true;
  }
  if (!(node instanceof Element) || !node.hasAttribute) {
    return false;
  }
  return (
    node.hasAttribute(DOMAIN_BTN_ATTR) ||
    node.hasAttribute(IP_BTN_ATTR) ||
    node.hasAttribute(URL_BTN_ATTR) ||
    node.hasAttribute(HASH_BTN_ATTR) ||
    node.hasAttribute(OVERLAY_ATTR)
  );
}

/** MutationObserver callback: queue changed subtrees and schedule scans. */
function onMutationForDomains(mutations: MutationRecord[]): void {
  let dirty = false;
  let needsSync = false;
  for (let i = 0; i < mutations.length; i++) {
    const m = mutations[i]!;
    if (isInsideOverlay(m.target)) {
      continue;
    }
    if (m.type === 'characterData') {
      if (m.target instanceof Text) {
        const textNode = m.target;
        const hadHits = cs.iocHits.some((hit) => hit.textNode === textNode);
        if (hadHits) {
          removeHitsForTextNode(textNode);
        }
        const parent = textNode.parentElement;
        if (parent && !isInsideOverlay(parent)) {
          cs.pendingMutationRoots.add(parent);
          dirty = true;
        }
      }
      continue;
    }
    if (m.type === 'attributes') {
      needsSync = true;
      continue;
    }
    if (m.type === 'childList') {
      if (m.removedNodes && m.removedNodes.length > 0) {
        for (let j = 0; j < m.removedNodes.length; j++) {
          pruneHitsInSubtree(m.removedNodes[j]!);
        }
        needsSync = true;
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
  } else if (needsSync) {
    scheduleBadgeSync();
  }
}

/** Stop MutationObserver and clear pending scan state. */
export function stopDomainObserver(): void {
  cancelScheduledDomainScan();
  cancelScrollScanDebounce();
  cancelBadgeSyncRaf();
  cs.pendingMutationRoots.clear();
  if (!cs.observer) {
    return;
  }
  cs.observer.disconnect();
  cs.observer = null;
}

/** Scan current page text and start observing DOM changes. */
export function startDomainObserver(): void {
  if (cs.observer || !cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
    return;
  }
  cs.pendingMutationRoots.clear();
  cancelScheduledDomainScan();
  ensureOverlayRoot();
  const docRoot = document.body || document.documentElement;
  processVisibleTextIocs(docRoot);
  scheduleBadgeSync();
  cs.observer = new MutationObserver(onMutationForDomains);
  cs.observer.observe(document.documentElement || document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['style', 'class'],
  });
}

/** Start or stop observer based on settings and blacklist state. */
export function applyContentIocSettings(): void {
  if (!cs.contentIocBadgesEnabled || isCurrentPageBlacklisted()) {
    stopDomainObserver();
    clearDomainDecorations();
    return;
  }
  startDomainObserver();
}

/** Register global listeners for panel close and badge resync. */
export function registerContentUiListeners(): void {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideDomainPanel();
    }
  });

  document.addEventListener(
    'scroll',
    () => {
      hideDomainPanel();
      scheduleBadgeSync();
      scheduleScrollDomainScan();
    },
    true,
  );

  window.addEventListener(
    'resize',
    () => {
      scheduleBadgeSync();
    },
    { passive: true },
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
        t.closest(`[${DOMAIN_BTN_ATTR}="1"]`) ||
        t.closest(`[${IP_BTN_ATTR}="1"]`) ||
        t.closest(`[${URL_BTN_ATTR}="1"]`) ||
        t.closest(`[${HASH_BTN_ATTR}="1"]`)
      ) {
        return;
      }
      hideDomainPanel();
    },
    true,
  );
}
