// Inline IoC scan + panel open (hover chip and panel callers).

import { sendToBackground } from '@/content/send-to-background';
import {
  applyMarkRiskStateForAll,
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
import { cs, type ContentIocKind, type ContentScanResult } from '@/content/state';

function wakeServiceWorkerThen(callback: () => void): void {
  void sendToBackground('GET_QUEUE').finally(() => {
    callback();
  });
}

function refreshChipAfterVerdict(kind: ContentIocKind, value: string): void {
  // Lazy import avoids a cycle with hover-chip (chip -> scan -> chip refresh).
  void import('@/content/highlight/hover-chip').then((mod) => {
    mod.refreshHoverChipIfShowing(kind, value);
  });
}

function disconnectInlineScanPort(): void {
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

/** Use cached result when available, otherwise trigger background scan. */
export function showCachedOrScanPanel(
  iocKind: ContentIocKind,
  value: string,
  anchorEl: HTMLElement,
): void {
  const cacheKey = inlineCacheKey(iocKind, value);
  const cached = cs.inlineScanCache.get(cacheKey);
  if (cached?.ok) {
    cs.panelLastScanResult = cached;
    const panel = ensureDomainPanel();
    const label = panelDisplayLabel(iocKind, value);
    panel.innerHTML = panelHtmlResult(label, cached, iocKind);
    attachPanelHandlers(value);
    positionPanelNear(anchorEl);
    applyMarkRiskStateForAll(iocKind, value, cached);
    refreshChipAfterVerdict(iocKind, value);
    return;
  }
  runInlineScan(iocKind, value, anchorEl);
}

function runInlineScan(
  iocKind: ContentIocKind,
  value: string,
  anchorEl: HTMLElement,
): void {
  disconnectInlineScanPort();
  cs.inlineScanGeneration += 1;
  const generation = cs.inlineScanGeneration;

  const panel = ensureDomainPanel();
  const label = panelDisplayLabel(iocKind, value);
  cs.panelLastScanResult = null;
  panel.innerHTML = panelHtmlLoading(label);
  attachPanelHandlers(value);
  positionPanelNear(anchorEl);
  wakeServiceWorkerThen(() => {
    if (generation !== cs.inlineScanGeneration) {
      return;
    }
    const cport = chrome.runtime.connect({ name: 'vt-single' });
    cs.inlineScanPort = cport;
    let handled = false;
    let timeoutTimer: number | null = null;

    function isStale(): boolean {
      return generation !== cs.inlineScanGeneration;
    }

    function finishWithError(message: string): void {
      if (handled || isStale()) {
        return;
      }
      handled = true;
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (cs.inlineScanPort === cport) {
        cs.inlineScanPort = null;
      }
      cs.panelLastScanResult = null;
      panel.innerHTML = panelHtmlError(label, message || ct('domainBadgeScanFailed'));
      attachPanelHandlers(value);
      positionPanelNear(anchorEl);
      try {
        cport.disconnect();
      } catch {
        // Port may already be gone.
      }
    }

    cport.onMessage.addListener((msg: { type?: string; result?: ContentScanResult }) => {
      if (!msg || msg.type !== 'SCAN_RESULT' || handled || isStale()) {
        return;
      }
      handled = true;
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (cs.inlineScanPort === cport) {
        cs.inlineScanPort = null;
      }
      const res = msg.result;
      if (!res?.ok) {
        cs.panelLastScanResult = null;
        panel.innerHTML = panelHtmlError(label, res || { errorKey: 'errorScanFailed' });
      } else {
        cs.panelLastScanResult = res;
        inlineScanCacheSet(inlineCacheKey(iocKind, value), res);
        applyMarkRiskStateForAll(iocKind, value, res);
        refreshChipAfterVerdict(iocKind, value);
        panel.innerHTML = panelHtmlResult(label, res, iocKind);
      }
      attachPanelHandlers(value);
      positionPanelNear(anchorEl);
      try {
        cport.disconnect();
      } catch {
        // Port may already be gone.
      }
    });

    cport.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (cs.inlineScanPort === cport) {
        cs.inlineScanPort = null;
      }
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
