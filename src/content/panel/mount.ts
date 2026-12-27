// Sayfa içi IoC detay paneli — mount, konumlandırma ve önbellek.

import { mountIsolated } from '@/content/ui-root';
import { isRectInViewport } from '@/content/badge-visibility';
import { shortenHash } from '@/content/content-utils';
import {
  INLINE_SCAN_CACHE_MAX,
  INLINE_SCAN_CACHE_ERROR_TTL_MS,
  INLINE_SCAN_CACHE_TTL_MS,
  cs,
  type ContentIocKind,
  type ContentScanResult,
  type IocMark,
} from '@/content/state';
import { clearAllMarks, resetAllMarkStatesToPending } from '@/content/highlight/marks';
import { disposeHighlights } from '@/content/highlight/registry';
import { disposeHoverChip, hideHoverChip } from '@/content/highlight/hover-chip';

import { hasFailedPeer } from '@/shared/scan/coverage';

import { computePanelPosition } from './position';
import { applyPanelScale } from './scale';

/** Generation for which the user dismissed the panel — ignore late scan results. */
let panelDismissedForGeneration = -1;

/** Coalesce scroll-driven panel reposition into one layout pass per frame. */
let panelRepositionRaf = 0;

export function isPanelDismissedForCurrentScan(): boolean {
  return panelDismissedForGeneration === cs.inlineScanGeneration;
}

/** Disconnects the live inline-scan port and finishes its session; safe if already gone. */
export function disconnectInlineScanPort(): void {
  const cleanup = cs.inlineScanSessionCleanup;
  if (cleanup) {
    cs.inlineScanSessionCleanup = null;
    cleanup();
    return;
  }
  if (!cs.inlineScanPort) {
    return;
  }
  const port = cs.inlineScanPort;
  cs.inlineScanPort = null;
  try {
    port.disconnect();
  } catch {
    // Port may already be gone.
  }
}

/** Panel başlığında gösterilecek IoC etiketini kısaltır (hash ve uzun URL'ler için). */
export function panelDisplayLabel(iocKind: ContentIocKind, value: string): string {
  const v = String(value || '');
  if (iocKind === 'file') {
    return shortenHash(v);
  }
  if (iocKind === 'url' && v.length > 56) {
    return v.slice(0, 48) + '…' + v.slice(-8);
  }
  return v;
}

/** Detay paneli DOM öğesini oluşturur veya mevcut olanı döndürür. */
export function ensureDomainPanel(): HTMLDivElement {
  if (cs.domainPanel && cs.domainPanel.isConnected) {
    return cs.domainPanel;
  }
  cs.domainPanel = document.createElement('div');
  cs.domainPanel.setAttribute('data-vt-domain-panel', '1');
  cs.domainPanel.className = 'vt-domain-panel';
  cs.domainPanel.setAttribute('data-vt-theme', cs.contentTheme);
  applyPanelScale(cs.domainPanel, cs.contentPanelScale);
  cs.domainPanel.hidden = true;
  // Closed shadow host: a hostile page cannot read or rewrite the verdict.
  mountIsolated(cs.domainPanel, 'data-vt-domain-panel');
  return cs.domainPanel;
}

/** Açık detay panelini gizler, içeriğini temizler ve son tarama sonucunu sıfırlar. */
export function hideDomainPanel(): void {
  if (!cs.domainPanel) {
    return;
  }
  // Dismiss BEFORE disconnect so onDisconnect cannot reopen via the error path.
  panelDismissedForGeneration = cs.inlineScanGeneration;
  disconnectInlineScanPort();
  cs.domainPanel.hidden = true;
  cs.domainPanel.removeAttribute('data-vt-panel-result-sig');
  cs.domainPanel.replaceChildren();
  cs.panelLastScanResult = null;
  cs.panelRedraw = null;
  cs.panelRescan = null;
  cs.panelAnchorMark = null;
  if (panelRepositionRaf !== 0) {
    cancelAnimationFrame(panelRepositionRaf);
    panelRepositionRaf = 0;
  }
}

/** Sayfadaki tüm IoC highlight mark'larını, hover chip'i ve paneli kaldırır. */
export function clearDomainDecorations(): void {
  cs.inlineScanGeneration += 1;
  disconnectInlineScanPort();
  clearAllMarks();
  disposeHoverChip();
  disposeHighlights();
  if (cs.scrollScanDebounceTimer !== null) {
    window.clearTimeout(cs.scrollScanDebounceTimer);
    cs.scrollScanDebounceTimer = null;
  }
  // Keep inlineScanCache so SPA blacklist hops / re-enable restore prior verdicts.
  hideDomainPanel();
}

function readMarkAnchorRect(mark: IocMark): DOMRect | null {
  if (![mark, ...(mark.rest ?? [])].every((part) => part.textNode.isConnected)) {
    return null;
  }
  try {
    const rect = mark.range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      return null;
    }
    return rect;
  } catch {
    return null;
  }
}

const PANEL_FALLBACK_WIDTH_PX = 304;
const PANEL_FALLBACK_HEIGHT_PX = 210;

function applyPanelPositionFromRect(rect: DOMRect): void {
  const panel = ensureDomainPanel();
  panel.hidden = false;
  const panelRect = panel.getBoundingClientRect();
  const width =
    panelRect.width > 0 ? panelRect.width : PANEL_FALLBACK_WIDTH_PX * cs.contentPanelScale;
  const height =
    panelRect.height > 0 ? panelRect.height : PANEL_FALLBACK_HEIGHT_PX * cs.contentPanelScale;
  const { left, top } = computePanelPosition({
    anchor: {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
    },
    panel: { width, height },
    viewport: { width: window.innerWidth, height: window.innerHeight },
  });
  const leftPx = left + 'px';
  const topPx = top + 'px';
  if (panel.style.left === leftPx && panel.style.top === topPx) {
    return;
  }
  panel.style.left = leftPx;
  panel.style.top = topPx;
}

/**
 * Detay panelini IoC mark Range'ine göre konumlandırır; ekran kenarı taşmalarını düzeltir.
 * Scroll reposition da aynı mark geometrisini kullanır (hover-chip gizlense bile).
 */
export function positionPanelNearMark(mark: IocMark): void {
  cs.panelAnchorMark = mark;
  const rect = readMarkAnchorRect(mark);
  if (!rect) {
    // Keep the open panel / in-flight scan: null rect is a transient geometry
    // miss (detached node, 0×0 range). Scroll path still dismisses via
    // repositionOpenPanelOnScroll when the anchor is truly gone / off-screen.
    return;
  }
  applyPanelPositionFromRect(rect);
}

/**
 * Scroll sırasında açık paneli mark Range'ine göre yeniden konumlandırır.
 * Mark DOM'dan düştüyse veya viewport dışındaysa paneli kapatır.
 */
function repositionOpenPanelOnScroll(): void {
  if (!cs.domainPanel || cs.domainPanel.hidden) {
    return;
  }
  const mark = cs.panelAnchorMark;
  if (!mark) {
    hideDomainPanel();
    return;
  }
  const rect = readMarkAnchorRect(mark);
  if (!rect || !isRectInViewport(rect, 0)) {
    hideDomainPanel();
    return;
  }
  applyPanelPositionFromRect(rect);
}

/** Schedule at most one panel reposition per animation frame. */
export function scheduleRepositionOpenPanelOnScroll(): void {
  if (panelRepositionRaf !== 0) {
    return;
  }
  panelRepositionRaf = requestAnimationFrame(() => {
    panelRepositionRaf = 0;
    repositionOpenPanelOnScroll();
  });
}

/** Satır-içi tarama sonucunu LRU mantığıyla önbelleğe yazar; boyut limitini aşınca en eskiyi siler. */
export function inlineScanCacheSet(key: string, value: ContentScanResult): void {
  if (cs.inlineScanCache.has(key)) {
    cs.inlineScanCache.delete(key);
  }
  const ttl = hasFailedPeer(value) ? INLINE_SCAN_CACHE_ERROR_TTL_MS : INLINE_SCAN_CACHE_TTL_MS;
  cs.inlineScanCache.set(key, { result: value, expiresAt: Date.now() + ttl });
  while (cs.inlineScanCache.size > INLINE_SCAN_CACHE_MAX) {
    const oldest = cs.inlineScanCache.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    cs.inlineScanCache.delete(oldest);
  }
}

export function inlineScanCacheGet(key: string): ContentScanResult | undefined {
  const entry = cs.inlineScanCache.get(key);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    cs.inlineScanCache.delete(key);
    return undefined;
  }
  return entry.result;
}

/**
 * CLEAR_SCAN_CACHE / Heimdall sonrası sayfa içi verdict cache'ini sıfırlar
 * ve painted mark renklerini pending'e çeker.
 */
export function clearInlineScanCache(): void {
  cs.inlineScanCache.clear();
  cs.inlineScanGeneration += 1;
  disconnectInlineScanPort();
  resetAllMarkStatesToPending();
  hideDomainPanel();
  hideHoverChip();
}
