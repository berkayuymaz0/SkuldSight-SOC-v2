// Content-script scan client for badge click -> single IoC scan + panel render.

import { sendToBackground } from '@/content/send-to-background';

import {
  applyBadgeRiskStateForAll,
  createBadge,
  ct,
  inlineCacheKey,
} from '@/content/page-ioc';
import {
  attachPanelHandlers,
  ensureDomainPanel,
  inlineScanCacheSet,
  panelDisplayLabel,
  panelHtmlError,
  panelHtmlLoading,
  panelHtmlResult,
  positionPanelNear,
} from '@/content/panel/index';
import {
  BADGE_ATTR_BY_KIND,
  OVERLAY_ATTR,
  cs,
  type ContentIocKind,
  type ContentScanResult,
  type IocRange,
} from '@/content/state';

export { collectIocRanges } from '@/core/ioc/extract/collect-ranges';

/** Wake service worker before scan by issuing a lightweight queue request. */
function wakeServiceWorkerThen(callback: () => void): void {
  void sendToBackground('GET_QUEUE').finally(() => {
    callback();
  });
}

/** On badge click, show cached panel immediately or start a new scan. */
export function onBadgeClick(ev: Event): void {
  ev.preventDefault();
  ev.stopPropagation();
  const btn = ev.currentTarget;
  if (!(btn instanceof HTMLButtonElement)) {
    return;
  }
  const kind = btn.getAttribute('data-vt-kind') as ContentIocKind | null;
  const attrs = kind ? BADGE_ATTR_BY_KIND[kind] : undefined;
  if (!attrs) {
    return;
  }
  const value = btn.getAttribute(attrs.val);
  if (!value) {
    return;
  }
  showCachedOrScanPanel(kind!, value, btn);
}

/** Use cached result when available, otherwise trigger background scan. */
function showCachedOrScanPanel(
  iocKind: ContentIocKind,
  value: string,
  anchorBtn: HTMLButtonElement,
): void {
  const cacheKey = inlineCacheKey(iocKind, value);
  const cached = cs.inlineScanCache.get(cacheKey);
  if (cached?.ok) {
    cs.panelLastScanResult = cached;
    const panel = ensureDomainPanel();
    const label = panelDisplayLabel(iocKind, value);
    panel.innerHTML = panelHtmlResult(label, cached, iocKind);
    attachPanelHandlers(value);
    positionPanelNear(anchorBtn);
    applyBadgeRiskStateForAll(iocKind, value, cached);
    return;
  }
  runInlineScan(iocKind, value, anchorBtn);
}

/** Send single IoC scan to background and update panel from port responses. */
function runInlineScan(
  iocKind: ContentIocKind,
  value: string,
  anchorBtn: HTMLButtonElement,
): void {
  const panel = ensureDomainPanel();
  const label = panelDisplayLabel(iocKind, value);
  cs.panelLastScanResult = null;
  panel.innerHTML = panelHtmlLoading(label);
  attachPanelHandlers(value);
  positionPanelNear(anchorBtn);
  wakeServiceWorkerThen(() => {
    const cport = chrome.runtime.connect({ name: 'vt-single' });
    let handled = false;
    let timeoutTimer: number | null = null;
    function finishWithError(message: string): void {
      if (handled) {
        return;
      }
      handled = true;
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      cs.panelLastScanResult = null;
      panel.innerHTML = panelHtmlError(label, message || ct('domainBadgeScanFailed'));
      attachPanelHandlers(value);
      positionPanelNear(anchorBtn);
      try {
        cport.disconnect();
      } catch {
        // Port may already be gone.
      }
    }

    cport.onMessage.addListener((msg: { type?: string; result?: ContentScanResult }) => {
      if (!msg || msg.type !== 'SCAN_RESULT' || handled) {
        return;
      }
      handled = true;
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      const res = msg.result;
      if (!res?.ok) {
        cs.panelLastScanResult = null;
        panel.innerHTML = panelHtmlError(label, res || { errorKey: 'errorScanFailed' });
      } else {
        cs.panelLastScanResult = res;
        inlineScanCacheSet(inlineCacheKey(iocKind, value), res);
        applyBadgeRiskStateForAll(iocKind, value, res);
        panel.innerHTML = panelHtmlResult(label, res, iocKind);
      }
      attachPanelHandlers(value);
      positionPanelNear(anchorBtn);
      try {
        cport.disconnect();
      } catch {
        // Port may already be gone.
      }
    });

    cport.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      finishWithError(ct('domainBadgeScanFailed'));
    });

    timeoutTimer = window.setTimeout(() => {
      finishWithError(ct('domainBadgeScanFailed'));
    }, 45000);

    cport.postMessage({
      type: 'SCAN_SINGLE',
      payload: value,
      stripNoise: false,
      source: 'content',
    });
  });
}

/** Returns whether text node must be excluded from IoC scanning. */
export function shouldSkipTextNode(node: Text | null): boolean {
  if (!node || !node.parentElement) {
    return true;
  }
  if (!node.nodeValue || node.nodeValue.trim().length < 4) {
    return true;
  }
  const p = node.parentElement;
  if (
    p.closest(
      'script,style,noscript,textarea,input,select,option,button,[contenteditable="true"]',
    )
  ) {
    return true;
  }
  if (p.closest(`[${OVERLAY_ATTR}="1"]`)) {
    return true;
  }
  if (p.closest('[data-vt-domain-panel="1"]')) {
    return true;
  }
  return false;
}

/** Create clickable badge for IoC range and attach click handler. */
export function createBadgeForRange(r: IocRange): HTMLButtonElement | null {
  const btn = createBadge(r.kind, r.value);
  if (btn) {
    btn.addEventListener('click', onBadgeClick, true);
  }
  return btn;
}
