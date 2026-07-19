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
  positionPanelNear,
  renderPanelError,
  renderPanelLoading,
  renderPanelResult,
} from '@/content/panel/index';
import { cs, type ContentIocKind, type ContentScanResult } from '@/content/state';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';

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
    renderPanelResult(panel, label, cached, iocKind);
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
  renderPanelLoading(panel, label);
  attachPanelHandlers(value);
  positionPanelNear(anchorEl);
  wakeServiceWorkerThen(() => {
    if (generation !== cs.inlineScanGeneration) {
      return;
    }
    const cport = chrome.runtime.connect({ name: 'vt-single' });
    cs.inlineScanPort = cport;
    let handled = false;
    let awaitingFinal = false;
    let timeoutTimer: number | null = null;
    let phaseBWatchdog: number | null = null;
    /** Popup port-client Phase B ile aynı üst sınır. */
    const PHASE_B_TIMEOUT_MS = 45_000;
    const INLINE_SCAN_TIMEOUT_MS = 45_000;

    function isStale(): boolean {
      return generation !== cs.inlineScanGeneration;
    }

    function clearTimeoutTimer(): void {
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    }

    function clearPhaseBWatchdog(): void {
      if (phaseBWatchdog !== null) {
        window.clearTimeout(phaseBWatchdog);
        phaseBWatchdog = null;
      }
    }

    function finishPort(): void {
      handled = true;
      awaitingFinal = false;
      clearTimeoutTimer();
      clearPhaseBWatchdog();
      if (cs.inlineScanPort === cport) {
        cs.inlineScanPort = null;
      }
      try {
        cport.disconnect();
      } catch {
        // Port may already be gone.
      }
    }

    function armPhaseBWatchdog(): void {
      clearPhaseBWatchdog();
      phaseBWatchdog = window.setTimeout(() => {
        phaseBWatchdog = null;
        if (handled || isStale()) {
          return;
        }
        // Final gelmezse partial sonucu koru — sync UI'yi silme
        awaitingFinal = false;
        finishPort();
      }, PHASE_B_TIMEOUT_MS);
    }

    function finishWithError(message: string): void {
      if (handled || isStale()) {
        return;
      }
      handled = true;
      awaitingFinal = false;
      clearTimeoutTimer();
      clearPhaseBWatchdog();
      if (cs.inlineScanPort === cport) {
        cs.inlineScanPort = null;
      }
      cs.panelLastScanResult = null;
      renderPanelError(panel, label, message || ct('domainBadgeScanFailed'));
      attachPanelHandlers(value);
      positionPanelNear(anchorEl);
      try {
        cport.disconnect();
      } catch {
        // Port may already be gone.
      }
    }

    function applyPanelResult(res: ContentScanResult, phase: 'sync' | 'final'): void {
      const normalized = { ...res } as ContentScanResult & Record<string, unknown>;
      if (res.presentation) {
        applyPresentationToFlatPayload(normalized, res.presentation);
      }
      const finalRes = normalized as ContentScanResult;
      cs.panelLastScanResult = finalRes;
      // Cache yalnız final — sync partial yazma (Phase B öncesi stale cache)
      if (phase === 'final') {
        inlineScanCacheSet(inlineCacheKey(iocKind, value), finalRes);
      }
      applyMarkRiskStateForAll(iocKind, value, finalRes);
      refreshChipAfterVerdict(iocKind, value);
      renderPanelResult(panel, label, finalRes, iocKind);
      attachPanelHandlers(value);
      positionPanelNear(anchorEl);
    }

    cport.onMessage.addListener(
      (msg: { type?: string; result?: ContentScanResult; phase?: 'sync' | 'final' }) => {
        if (!msg || msg.type !== 'SCAN_RESULT' || isStale()) {
          return;
        }
        const phase = msg.phase ?? 'final';
        const res = msg.result;

        if (!res?.ok) {
          // Phase B beklenirken partial hata — portu öldürme
          if (res?.asyncPeersPending === true && phase !== 'final') {
            awaitingFinal = true;
            clearTimeoutTimer();
            applyPanelResult(res, 'sync');
            armPhaseBWatchdog();
            return;
          }
          if (handled && !awaitingFinal) {
            return;
          }
          handled = true;
          awaitingFinal = false;
          clearTimeoutTimer();
          clearPhaseBWatchdog();
          if (cs.inlineScanPort === cport) {
            cs.inlineScanPort = null;
          }
          cs.panelLastScanResult = null;
          renderPanelError(panel, label, res || { errorKey: 'errorScanFailed' });
          attachPanelHandlers(value);
          positionPanelNear(anchorEl);
          try {
            cport.disconnect();
          } catch {
            // Port may already be gone.
          }
          return;
        }

        applyPanelResult(res, phase);

        if (phase === 'final') {
          finishPort();
        } else if (res.asyncPeersPending === true) {
          awaitingFinal = true;
          clearTimeoutTimer();
          armPhaseBWatchdog();
        } else {
          finishPort();
        }
      },
    );

    cport.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (cs.inlineScanPort === cport) {
        cs.inlineScanPort = null;
      }
      clearPhaseBWatchdog();
      if (handled || isStale()) {
        return;
      }
      // Sync partial geldiyse disconnect'te hata gösterme — partial UI kalsın
      if (awaitingFinal && cs.panelLastScanResult) {
        handled = true;
        return;
      }
      finishWithError(ct('domainBadgeScanFailed'));
    });

    timeoutTimer = window.setTimeout(() => {
      if (handled || isStale()) {
        return;
      }
      // Phase B beklenirken partial varsa ana zaman aşımı UI'yi silmesin
      if (awaitingFinal && cs.panelLastScanResult) {
        awaitingFinal = false;
        finishPort();
        return;
      }
      finishWithError(ct('domainBadgeScanFailed'));
    }, INLINE_SCAN_TIMEOUT_MS);

    cport.postMessage({
      type: 'SCAN_SINGLE',
      payload: value,
      stripNoise: false,
      source: 'content',
    });
  });
}
