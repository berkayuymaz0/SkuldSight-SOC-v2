// Inline IoC scan + panel open (hover chip and panel callers).

import { sendToBackground } from '@/content/send-to-background';
import {
  applyMarkRiskStateForAll,
  ct,
  inlineCacheKey,
} from '@/content/page-ioc';
import {
  attachPanelHandlers,
  disconnectInlineScanPort,
  ensureDomainPanel,
  inlineScanCacheSet,
  inlineScanCacheGet,
  isPanelDismissedForCurrentScan,
  panelDisplayLabel,
  positionPanelNearMark,
  renderPanelError,
  renderPanelLoading,
  renderPanelResult,
} from '@/content/panel/index';
import { cs, type ContentScanResult, type IocMark } from '@/content/state';
import { finalizePendingScanPayload } from '@/shared/scan/finalize-pending-payload';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import { createSingleScanPortSession } from '@/shared/scan/port-session';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';
import { INLINE_SCAN_TIMEOUT_MS, PHASE_B_TIMEOUT_MS } from '@/shared/scan/timeouts';
import { moveMarksForValue } from '@/content/highlight/marks';

function wakeServiceWorkerThen(callback: () => void): void {
  // Wake is best-effort; port setup below owns the visible connection error.
  void sendToBackground('GET_QUEUE').then(callback, callback);
}

function refreshChipAfterVerdict(kind: IocMark['kind'], value: string): void {
  // Lazy import avoids a cycle with hover-chip (chip -> scan -> chip refresh).
  void import('@/content/highlight/hover-chip').then((mod) => {
    mod.refreshHoverChipIfShowing(kind, value);
  });
}

/** Use cached result when available, otherwise trigger background scan. */
export function showCachedOrScanPanel(mark: IocMark): void {
  const iocKind = mark.kind;
  const value = mark.value;
  const cacheKey = inlineCacheKey(iocKind, value);
  const cached = inlineScanCacheGet(cacheKey);
  if (cached?.ok) {
    // Cached navigation also supersedes a live scan (including its delayed SW wake).
    cs.inlineScanGeneration += 1;
    disconnectInlineScanPort();
    cs.panelLastScanResult = cached;
    const panel = ensureDomainPanel();
    const label = panelDisplayLabel(iocKind, value);
    renderPanelResult(panel, label, cached, iocKind);
    attachPanelHandlers(value);
    positionPanelNearMark(mark);
    applyMarkRiskStateForAll(iocKind, value, cached);
    refreshChipAfterVerdict(iocKind, value);
    return;
  }
  runInlineScan(mark);
}

function runInlineScan(mark: IocMark): void {
  const iocKind = mark.kind;
  const value = mark.value;
  disconnectInlineScanPort();
  cs.inlineScanGeneration += 1;
  const generation = cs.inlineScanGeneration;

  const panel = ensureDomainPanel();
  const label = panelDisplayLabel(iocKind, value);
  cs.panelLastScanResult = null;
  moveMarksForValue(iocKind, value, 'pending');
  refreshChipAfterVerdict(iocKind, value);
  renderPanelLoading(panel, label);
  attachPanelHandlers(value);
  positionPanelNearMark(mark);

  // Overall timer + helpers before SW wake/connect — connect throw must not stick loading.
  let handled = false;
  let awaitingFinal = false;
  let timeoutTimer: number | null = null;
  let sessionHandle: ReturnType<typeof createSingleScanPortSession> | null = null;

  function isStale(): boolean {
    return generation !== cs.inlineScanGeneration || isPanelDismissedForCurrentScan();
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
    if (cs.inlineScanSessionCleanup) {
      cs.inlineScanSessionCleanup = null;
    }
    if (cs.inlineScanPort === sessionHandle?.port) {
      cs.inlineScanPort = null;
    }
    sessionHandle?.finish();
  }

  function finishWithError(message: string): void {
    if (handled || isStale()) {
      // Still abort SW work if dismiss raced after connect.
      if (!handled && isPanelDismissedForCurrentScan()) {
        finishPort();
      }
      return;
    }
    handled = true;
    awaitingFinal = false;
    clearTimeoutTimer();
    if (cs.inlineScanSessionCleanup) {
      cs.inlineScanSessionCleanup = null;
    }
    if (cs.inlineScanPort === sessionHandle?.port) {
      cs.inlineScanPort = null;
    }
    cs.panelLastScanResult = null;
    applyMarkRiskStateForAll(iocKind, value, { ok: false });
    refreshChipAfterVerdict(iocKind, value);
    renderPanelError(panel, label, message || ct('domainBadgeScanFailed'));
    attachPanelHandlers(value);
    positionPanelNearMark(mark);
    sessionHandle?.finish();
  }

  // Register before SW wake so dismiss/restart during wake still clears the overall timer.
  cs.inlineScanSessionCleanup = finishPort;

  timeoutTimer = window.setTimeout(() => {
    if (handled) {
      return;
    }
    if (isStale()) {
      finishPort();
      return;
    }
    if (awaitingFinal && cs.panelLastScanResult) {
      finalizePartialAsTerminal();
      return;
    }
    finishWithError(ct('errorScanTimeout'));
  }, INLINE_SCAN_TIMEOUT_MS);

  function finalizePartialAsTerminal(errorKey?: string): void {
    if (handled || isStale()) {
      if (!handled && isPanelDismissedForCurrentScan()) {
        finishPort();
      }
      return;
    }
    awaitingFinal = false;
    handled = true;
    clearTimeoutTimer();
    if (cs.inlineScanSessionCleanup) {
      cs.inlineScanSessionCleanup = null;
    }
    if (cs.inlineScanPort === sessionHandle?.port) {
      cs.inlineScanPort = null;
    }
    const last = cs.panelLastScanResult;
    if (last && hasAnyPendingPeer(last)) {
      applyPanelResult(
        finalizePendingScanPayload(
          last,
          errorKey ? { errorKey } : undefined,
        ) as ContentScanResult,
        'final',
        {
          cache: false,
        },
      );
    }
    sessionHandle?.finish();
  }

  function applyPanelResult(
    res: ContentScanResult,
    phase: 'partial' | 'final',
    opts?: { cache?: boolean },
  ): void {
    if (isStale()) {
      return;
    }
    const normalized = { ...res } as ContentScanResult & Record<string, unknown>;
    if (res.presentation) {
      applyPresentationToFlatPayload(normalized, res.presentation);
    }
    const finalRes = normalized as ContentScanResult;
    cs.panelLastScanResult = finalRes;
    if (phase === 'final' && opts?.cache !== false) {
      inlineScanCacheSet(inlineCacheKey(iocKind, value), finalRes);
    }
    applyMarkRiskStateForAll(iocKind, value, finalRes);
    refreshChipAfterVerdict(iocKind, value);
    renderPanelResult(panel, label, finalRes, iocKind);
    attachPanelHandlers(value);
    positionPanelNearMark(mark);
  }

  wakeServiceWorkerThen(() => {
    // Dismiss during SW wake must not connect — otherwise port/SW orphan until timeout.
    if (generation !== cs.inlineScanGeneration || isPanelDismissedForCurrentScan() || handled) {
      return;
    }

    try {
      sessionHandle = createSingleScanPortSession({
        isStale,
        phaseBTimeoutMs: PHASE_B_TIMEOUT_MS,
        onPhaseBTimeout: () => {
          finalizePartialAsTerminal('errorPeerTimeout');
        },
        onInvalidMessage: () => {
          if (handled || isStale()) {
            if (!handled && isPanelDismissedForCurrentScan()) {
              finishPort();
            }
            return;
          }
          if (cs.inlineScanPort === sessionHandle?.port) {
            cs.inlineScanPort = null;
          }
          if (awaitingFinal && cs.panelLastScanResult) {
            finalizePartialAsTerminal('errorNoResponse');
            return;
          }
          finishWithError(ct('errorNoResponse'));
        },
        onDisconnect: () => {
          if (cs.inlineScanPort === sessionHandle?.port) {
            cs.inlineScanPort = null;
          }
          if (handled || isStale()) {
            finishPort();
            return;
          }
          if (awaitingFinal && cs.panelLastScanResult) {
            finalizePartialAsTerminal('errorPortDisconnected');
            return;
          }
          finishWithError(ct('errorExtension'));
        },
        onDecision: (decision) => {
          if (handled || isStale()) {
            if (!handled && isPanelDismissedForCurrentScan()) {
              finishPort();
            }
            return;
          }

          if (decision.kind === 'error_missing_result') {
            finishWithError(ct('errorNoResponse'));
            return;
          }

          if (decision.kind === 'error_finish') {
            if (awaitingFinal && cs.panelLastScanResult) {
              finalizePartialAsTerminal(
                typeof (decision.result as { errorKey?: string } | null)?.errorKey === 'string'
                  ? (decision.result as { errorKey: string }).errorKey
                  : 'errorScanFailed',
              );
              return;
            }
            handled = true;
            awaitingFinal = false;
            clearTimeoutTimer();
            if (cs.inlineScanSessionCleanup) {
              cs.inlineScanSessionCleanup = null;
            }
            if (cs.inlineScanPort === sessionHandle?.port) {
              cs.inlineScanPort = null;
            }
            cs.panelLastScanResult = null;
            applyMarkRiskStateForAll(iocKind, value, { ok: false });
            refreshChipAfterVerdict(iocKind, value);
            renderPanelError(
              panel,
              label,
              (decision.result as ContentScanResult) || { errorKey: 'errorScanFailed' },
            );
            attachPanelHandlers(value);
            positionPanelNearMark(mark);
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
            const finalRes = decision.result as ContentScanResult;
            applyPanelResult(finalRes, decision.phase);
            if (finalRes.persistError || finalRes.asyncPeersFailed) {
              const note = document.createElement('div');
              note.className = 'vt-domain-panel-status';
              note.textContent = finalRes.persistError
                ? ct('toastScanPersistFailed')
                : ct('toastAsyncPeersIncomplete');
              panel.appendChild(note);
            }
            finishPort();
          }
        },
      });
    } catch {
      finishWithError(ct('errorExtension'));
      return;
    }

    cs.inlineScanPort = sessionHandle.port;
    sessionHandle.postScan({
      payload: value,
      stripNoise: false,
      source: 'content',
    });
  });
}
