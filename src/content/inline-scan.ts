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
import { finalizePendingScanPayload } from '@/shared/scan/finalize-pending-payload';
import { createSingleScanPortSession } from '@/shared/scan/port-session';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';
import { INLINE_SCAN_TIMEOUT_MS, PHASE_B_TIMEOUT_MS } from '@/shared/scan/timeouts';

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

    let handled = false;
    let awaitingFinal = false;
    let timeoutTimer: number | null = null;
    let sessionHandle: ReturnType<typeof createSingleScanPortSession> | null = null;

    function isStale(): boolean {
      return generation !== cs.inlineScanGeneration;
    }

    function clearTimeoutTimer(): void {
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    }

    function finishPort(): void {
      handled = true;
      awaitingFinal = false;
      clearTimeoutTimer();
      if (cs.inlineScanPort === sessionHandle?.port) {
        cs.inlineScanPort = null;
      }
      sessionHandle?.finish();
    }

    function finishWithError(message: string): void {
      if (handled || isStale()) {
        return;
      }
      handled = true;
      awaitingFinal = false;
      clearTimeoutTimer();
      if (cs.inlineScanPort === sessionHandle?.port) {
        cs.inlineScanPort = null;
      }
      cs.panelLastScanResult = null;
      renderPanelError(panel, label, message || ct('domainBadgeScanFailed'));
      attachPanelHandlers(value);
      positionPanelNear(anchorEl);
      sessionHandle?.finish();
    }

    function applyPanelResult(
      res: ContentScanResult,
      phase: 'partial' | 'final',
      opts?: { cache?: boolean },
    ): void {
      const normalized = { ...res } as ContentScanResult & Record<string, unknown>;
      if (res.presentation) {
        applyPresentationToFlatPayload(normalized, res.presentation);
      }
      const finalRes = normalized as ContentScanResult;
      cs.panelLastScanResult = finalRes;
      // Cache yalnız gerçek final — timeout demote'u yeniden taramayı engellemesin
      if (phase === 'final' && opts?.cache !== false) {
        inlineScanCacheSet(inlineCacheKey(iocKind, value), finalRes);
      }
      applyMarkRiskStateForAll(iocKind, value, finalRes);
      refreshChipAfterVerdict(iocKind, value);
      renderPanelResult(panel, label, finalRes, iocKind);
      attachPanelHandlers(value);
      positionPanelNear(anchorEl);
    }

    function finalizePartialAsTerminal(): void {
      awaitingFinal = false;
      handled = true;
      clearTimeoutTimer();
      if (cs.inlineScanPort === sessionHandle?.port) {
        cs.inlineScanPort = null;
      }
      const last = cs.panelLastScanResult;
      if (last && (last.asyncPeersPending || (last.pendingPeers?.length ?? 0) > 0)) {
        applyPanelResult(finalizePendingScanPayload(last) as ContentScanResult, 'final', {
          cache: false,
        });
      }
    }

    sessionHandle = createSingleScanPortSession({
      isStale,
      phaseBTimeoutMs: PHASE_B_TIMEOUT_MS,
      onPhaseBTimeout: () => {
        // Final gelmezse partial'ı terminalize et — stuck pending önle
        finalizePartialAsTerminal();
      },
      onDisconnect: () => {
        if (cs.inlineScanPort === sessionHandle?.port) {
          cs.inlineScanPort = null;
        }
        if (handled || isStale()) {
          return;
        }
        if (awaitingFinal && cs.panelLastScanResult) {
          finalizePartialAsTerminal();
          return;
        }
        finishWithError(ct('errorScanTimeout'));
      },
      onDecision: (decision) => {
        if (isStale()) {
          return;
        }

        if (decision.kind === 'error_missing_result') {
          finishWithError(ct('domainBadgeScanFailed'));
          return;
        }

        if (decision.kind === 'error_finish') {
          if (handled && !awaitingFinal) {
            return;
          }
          handled = true;
          awaitingFinal = false;
          clearTimeoutTimer();
          if (cs.inlineScanPort === sessionHandle?.port) {
            cs.inlineScanPort = null;
          }
          cs.panelLastScanResult = null;
          renderPanelError(
            panel,
            label,
            (decision.result as ContentScanResult) || { errorKey: 'errorScanFailed' },
          );
          attachPanelHandlers(value);
          positionPanelNear(anchorEl);
          sessionHandle?.finish();
          return;
        }

        if (decision.kind === 'apply_wait') {
          awaitingFinal = true;
          if (decision.clearOverallTimeout) {
            clearTimeoutTimer();
          }
          applyPanelResult(decision.result as ContentScanResult, 'partial');
          return;
        }

        if (decision.kind === 'apply_finish') {
          applyPanelResult(decision.result as ContentScanResult, decision.phase);
          finishPort();
        }
      },
    });

    cs.inlineScanPort = sessionHandle.port;

    timeoutTimer = window.setTimeout(() => {
      if (handled || isStale()) {
        return;
      }
      // Phase B beklenirken partial varsa demote et — stuck pending önle
      if (awaitingFinal && cs.panelLastScanResult) {
        finalizePartialAsTerminal();
        return;
      }
      finishWithError(ct('errorScanTimeout'));
    }, INLINE_SCAN_TIMEOUT_MS);

    sessionHandle.postScan({
      payload: value,
      stripNoise: false,
      source: 'content',
    });
  });
}
