// vt-single port controller — single IoC scan run/stop/finalize.

import { t } from '@/i18n';
import {
  bumpSessionAndDisconnect,
  createSingleScanPortSession,
  decidePortInterrupt,
  finalizePendingOnUserCancel,
  finalizePendingScanPayload,
  finalizeWithTerminalResult,
  hasAnyPendingPeer,
  softTerminalErrorKeyFor,
} from '@/shared/scan';

import { saveScanDraft } from '@/shared/scan/input-draft';

import {
  renderResult,
  startQueuePoll,
  stopQueuePoll,
  updateQueueBadge,
} from '@/ui/popup/result';
import {
  renderHeroFromPayload,
  renderThreatDashboard,
} from '@/ui/popup/result/threat';
import { showNoteWithoutResult } from '@/ui/popup/result/note-block';
import { syncResultFooterLinks } from '@/ui/popup/result/peer-footer';
import { normalizeUiThreatLevel } from '@/ui/popup/result/threat/render-context-shared';
import {
  collapseScanInput,
  hideError,
  offerRescan,
  resolveErrorMessage,
  setLoading,
  showCopyToast,
  showError,
  syncScanResultOpenClass,
  wakeServiceWorkerThen,
} from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { dom, popupState, type ScanResultPayload, SINGLE_SCAN_TIMEOUT_MS } from '@/ui/popup/state';

import { resetBatchExport } from './batch-csv';
import { loadRecentList } from './batch-history';
import {
  clearSingleScanPort,
  clearSingleScanTimer,
  disconnectActiveSingleScanPort,
} from './scan-lifecycle';
import {
  disconnectActiveBatchPort,
  endSingleScanUi,
  isSingleScanStopVisible,
  syncSingleStopButton,
} from './scan-ui-binder';

function finishSingleScanCancelled(): void {
  endSingleScanUi();
  clearSingleScanTimer();

  const last = popupState.lastResultPayload;
  if (last && hasAnyPendingPeer(last)) {
    const finalized = finalizePendingOnUserCancel(last) as ScanResultPayload;
    popupState.lastResultPayload = finalized;
    renderResult(finalized, { preserveScroll: true });
    // Background owns the serialized context bridge, including abort finalization.
  }

  showCopyToast(t('scanStopped'));
  popupState.singleUserCancelled = false;
}

export function stopSingleScan(): void {
  if (!isSingleScanStopVisible()) {
    return;
  }
  popupState.singleUserCancelled = true;
  // bump session ⇒ disconnect (shared cancel façade; BG aborts on disconnect).
  bumpSessionAndDisconnect({
    bumpSession: () => {
      popupState.scanSessionId += 1;
    },
    takePort: () => {
      const port = popupState.singleScanPort;
      clearSingleScanPort();
      return port;
    },
  });

  finishSingleScanCancelled();
}

/** Tek bir IoC'yi vt-single portu ile tarar ve dönen sonucu sonuç kartında gösterir. */
export function runSingleScan(line: string, session: number): void {
  disconnectActiveBatchPort();
  disconnectActiveSingleScanPort();
  resetBatchExport();
  hideError();
  popupState.singleUserCancelled = false;
  if (dom.resultWrap) {
    dom.resultWrap.hidden = true;
  }
  if (dom.resultCard) {
    dom.resultCard.hidden = false;
  }
  syncScanResultOpenClass();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  setLoading(true);
  syncSingleStopButton(true);
  startQueuePoll();
  // Önceki session timer'ını da temizle (session-scoped clear yeni id ile eşleşmez).
  clearSingleScanTimer();
  let didTimeout = false;
  let sessionHandle: ReturnType<typeof createSingleScanPortSession> | null = null;
  popupState.singleScanTimerSessionId = session;
  popupState.singleScanTimer = window.setTimeout(() => {
    if (popupState.singleScanTimerSessionId === session) {
      popupState.singleScanTimer = null;
    }
    if (session !== popupState.scanSessionId) {
      return;
    }
    didTimeout = true;
    clearSingleScanPort();
    endSingleScanUi();
    showError(() => t('errorScanTimeout'));
    offerRescan(line);
    showNoteWithoutResult(line);
    collapseScanInput();
    try {
      sessionHandle?.finish();
    } catch {
      /* ignore */
    }
  }, SINGLE_SCAN_TIMEOUT_MS);

  void wakeServiceWorkerThen().then((wakeErr) => {
    if (session !== popupState.scanSessionId || didTimeout) {
      clearSingleScanTimer(session);
      return;
    }
    if (wakeErr) {
      clearSingleScanTimer(session);
      endSingleScanUi();
      showError(() => wakeErr.message || t('errorExtension'));
      offerRescan(line);
      showNoteWithoutResult(line);
      return;
    }

    let sawOkResult = false;
    let awaitingFinal = false;

    function finishPort(): void {
      awaitingFinal = false;
      if (popupState.singleScanPort === sessionHandle?.port) {
        clearSingleScanPort();
      }
      sessionHandle?.finish();
    }

    function finalizePartialAsTerminal(
      errorKey?: string,
      terminal?: ScanResultPayload | null,
    ): void {
      awaitingFinal = false;
      if (popupState.singleScanPort === sessionHandle?.port) {
        clearSingleScanPort();
      }
      endSingleScanUi();
      const last = popupState.lastResultPayload;
      if (last && terminal && errorKey) {
        renderResult(finalizeWithTerminalResult(last, terminal, errorKey), { preserveScroll: true });
      } else if (last && hasAnyPendingPeer(last)) {
        renderResult(
          finalizePendingScanPayload(
            last,
            errorKey ? { errorKey } : undefined,
          ) as ScanResultPayload,
          { preserveScroll: true },
        );
      }
    }

    function applyPortInterrupt(
      reason: Parameters<typeof decidePortInterrupt>[0]['reason'],
      result?: { errorKey?: unknown } | null,
    ): void {
      const decision = decidePortInterrupt({
        reason,
        hasPartialProgress: awaitingFinal || sawOkResult,
        result,
      });
      if (decision.kind === 'soft_finalize') {
        finalizePartialAsTerminal(decision.errorKey);
        return;
      }
      clearSingleScanTimer(session);
      endSingleScanUi();
      if (reason === 'error_finish' && result) {
        showError(result);
      } else {
        showError(() => t(decision.errorKey as 'errorNoResponse' | 'errorExtension'));
      }
      offerRescan(line);
      showNoteWithoutResult(line);
    }

    sessionHandle = createSingleScanPortSession({
      isStale: () => session !== popupState.scanSessionId || didTimeout,
      onPhaseBTimeout: () => {
        // Final gelmezse partial'ı terminalize et — stuck pending spinner önle
        finalizePartialAsTerminal(softTerminalErrorKeyFor('phase_b_timeout'));
      },
      onInvalidMessage: () => {
        if (didTimeout || session !== popupState.scanSessionId) {
          return;
        }
        if (popupState.singleScanPort === sessionHandle?.port) {
          clearSingleScanPort();
        }
        // Zod parse fail — treat like an interrupted stream so UI does not stick loading.
        applyPortInterrupt('invalid_message');
      },
      onDisconnect: () => {
        if (popupState.singleScanPort === sessionHandle?.port) {
          clearSingleScanPort();
        }
        if (didTimeout || session !== popupState.scanSessionId || sessionHandle?.isFinished()) {
          return;
        }
        // User Stop already soft-finalized; ignore residual disconnect as cancel.
        if (popupState.singleUserCancelled) {
          return;
        }
        // Phase B disconnect → onPhaseBTimeout path; burada yalnız pre-partial kopuş
        applyPortInterrupt('disconnect');
      },
      onDecision: (decision) => {
        if (didTimeout || session !== popupState.scanSessionId) {
          return;
        }

        if (decision.kind === 'error_missing_result') {
          finishPort();
          applyPortInterrupt('missing_result');
          return;
        }

        if (decision.kind === 'error_finish') {
          // Phase B / post-partial error: terminalize sticky pending like disconnect.
          const result = decision.result as { errorKey?: unknown } | null;
          if (awaitingFinal || sawOkResult) {
            clearSingleScanTimer(session);
            finishPort();
            finalizePartialAsTerminal(
              softTerminalErrorKeyFor('error_finish', result),
              decision.result as ScanResultPayload | null,
            );
            void loadRecentList({ force: true });
            collapseScanInput();
            return;
          }
          finishPort();
          clearSingleScanTimer(session);
          endSingleScanUi();
          void loadRecentList({ force: true });
          showError(decision.result);
          offerRescan(line);
          showNoteWithoutResult(line);
          collapseScanInput();
          return;
        }

        if (decision.kind === 'apply_wait' || decision.kind === 'apply_finish') {
          const res = decision.result as ScanResultPayload;
          const isFirstResult = !sawOkResult;
          if (isFirstResult) {
            sawOkResult = true;
            clearSingleScanTimer(session);
            if (!popupState.inputHasDraft) {
              void saveScanDraft('').catch((err) => logPopupError('popup:draftClear', err));
            }
            setLoading(false);
            // Phase B: Stop still visible — keep Scan disabled + busy until apply_finish.
            if (decision.kind === 'apply_wait' && dom.btnScan) {
              dom.btnScan.disabled = true;
              dom.btnScan.setAttribute('aria-busy', 'true');
            }
            stopQueuePoll();
            void updateQueueBadge();
            void loadRecentList({ force: true });
          }
          // First partial must initialize and reveal the result card on both UI surfaces.
          // Later partials update peers + aggregate hero/verdict; final refreshes the whole card.
          if (decision.kind === 'apply_wait' && !isFirstResult) {
            popupState.lastResultPayload = res;
            // Presentation-first mid-stream: dual-read via peerSlots/presentation.cards
            // (no applyPresentationToFlatPayload — ADR-021 / Wave 6).
            // Single dashboard pass (mount + peer cards live inside renderThreatDashboard).
            dom.resultCard?.setAttribute(
              'data-level',
              normalizeUiThreatLevel(res.threatLevel),
            );
            renderHeroFromPayload(res);
            renderThreatDashboard(res, { streamPartial: true });
            syncResultFooterLinks(res);
          } else {
            // The last source must not throw a reader back to the top.
            renderResult(res, { preserveScroll: !isFirstResult });
          }
          if (decision.kind === 'apply_finish') {
            // Phase B may have left Scan disabled after setLoading(false); reopen CTA.
            endSingleScanUi();
            if (res.persistError) {
              showCopyToast(t('toastScanPersistFailed'));
            } else if (res.asyncPeersFailed) {
              showCopyToast(t('toastAsyncPeersIncomplete'));
            }
            finishPort();
            return;
          }
          awaitingFinal = true;
          if (dom.btnScan) {
            dom.btnScan.disabled = true;
            dom.btnScan.setAttribute('aria-busy', 'true');
          }
        }
      },
    });

    popupState.singleScanPort = sessionHandle.port;
    sessionHandle.postScan({
      payload: line,
      stripNoise: true,
      source: 'popup',
    });
  });
}
