// vt-single ve vt-batch portları üzerinden tarama istekleri.

import { t } from '@/i18n';
import { createBatchScanPortSession } from '@/shared/scan/batch-port-session';
import { createSingleScanPortSession } from '@/shared/scan/port-session';
import { finalizePendingOnUserCancel, finalizePendingScanPayload } from '@/shared/scan/finalize-pending-payload';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import { batchWallTimeoutMs } from '@/shared/scan/timeouts';

import {
  renderResult,
  startQueuePoll,
  stopQueuePoll,
  threatLabelFromLevel,
  updateQueueBadge,
} from '@/ui/popup/result';
import {
  mountPeerSlots,
  renderHeroFromPayload,
  renderPeerThreatCards,
  renderThreatDashboard,
} from '@/ui/popup/result/threat';
import { syncResultFooterLinks } from '@/ui/popup/result/peer-footer';
import { normalizeUiThreatLevel } from '@/ui/popup/result/threat/render-context-shared';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';

import { dom, popupState, type BatchLineEl, type ScanResultPayload, SINGLE_SCAN_TIMEOUT_MS } from '@/ui/popup/state';

import {
  appendFragment,
  clearElement,
  collapseScanInput,
  hideError,
  resolveErrorMessage,
  setLoading,
  setScanInputExpanded,
  showCopyToast,
  showError,
  syncScanResultOpenClass,
  wakeServiceWorkerThen,
} from '@/ui/popup/helpers';

import {
  appendBatchExportRow,
  appendBatchSummaryRowFromMessage,
  initBatchExport,
  resetBatchExport,
  setBatchLineStatus,
} from './batch-csv';

import { loadRecentList, saveBatchSummary } from './batch-history';

import { setFileActionMode, syncBatchDownloadButton } from './file-input';

import { updateScanCompactPreview } from '@/ui/popup/helpers/scan-form';

import {
  clearBatchPort,
  clearSingleScanPort,
  clearSingleScanTimer,
  disconnectActiveBatchPort as disconnectBatchPortBase,
  disconnectActiveSingleScanPort,
  setSingleStopRunning,
} from './scan-lifecycle';

// Aktif batch taramasının işlenen satır index'leri — interrupt yolunda pending satırları
// "cancelled" olarak işaretlemek için (bkz. `finalizeBatchScanInterrupted`).
let currentBatchProcessedIndexes: Set<number> = new Set();

function syncBatchStopButton(running: boolean): void {
  if (!dom.btnBatchStop) {
    return;
  }
  dom.btnBatchStop.hidden = !running;
  dom.btnBatchStop.disabled = !running;
}

function syncSingleStopButton(running: boolean): void {
  setSingleStopRunning(running);
}

function disconnectActiveBatchPort(): void {
  disconnectBatchPortBase(() => {
    syncBatchStopButton(false);
  });
}

function markPendingBatchLinesCancelled(
  items: BatchLineEl[],
  processedBatchIndexes: Set<number>,
): void {
  const cancelledLabel = t('batchCancelled');
  items.forEach((li, idx) => {
    if (processedBatchIndexes.has(idx)) {
      return;
    }
    setBatchLineStatus(li, cancelledLabel, 'is-cancelled');
  });
}

function setBatchProgress(completed: number, total: number): void {
  const frac = total ? Math.round((completed / total) * 100) : 0;
  if (dom.batchBarFill) {
    dom.batchBarFill.style.width = `${frac}%`;
    const bar = dom.batchBarFill.parentElement;
    if (bar?.getAttribute('role') === 'progressbar') {
      bar.setAttribute('aria-valuenow', String(frac));
      bar.setAttribute('aria-valuemax', '100');
    }
  }
  if (dom.batchProgressLabel) {
    dom.batchProgressLabel.textContent = `${completed} / ${total}`;
  }
}

function clearBatchScanUi(): void {
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  if (dom.batchLinesEl) {
    clearElement(dom.batchLinesEl);
  }
  if (dom.batchBarFill) {
    dom.batchBarFill.style.width = '0%';
    const bar = dom.batchBarFill.parentElement;
    if (bar?.getAttribute('role') === 'progressbar') {
      bar.setAttribute('aria-valuenow', '0');
    }
  }
  if (dom.batchProgressLabel) {
    dom.batchProgressLabel.textContent = '';
  }
  syncBatchStopButton(false);
  if (dom.btnBatchDownload) {
    dom.btnBatchDownload.hidden = true;
  }
  if (dom.resultWrap) {
    dom.resultWrap.hidden = true;
  }
  if (dom.resultCard) {
    dom.resultCard.hidden = false;
  }
  syncScanResultOpenClass();
  popupState.lastResultPayload = null;
  if (dom.input) {
    dom.input.value = '';
    updateScanCompactPreview();
  }
  setFileActionMode('load');
  resetBatchExport();
  setScanInputExpanded(true);
  hideError();
  currentBatchProcessedIndexes = new Set();
}

function isBatchScanUiActive(): boolean {
  return !!(dom.btnBatchStop && !dom.btnBatchStop.hidden);
}

function isSingleScanStopVisible(): boolean {
  return !!(
    dom.btnSingleStop &&
    !dom.btnSingleStop.hidden &&
    !dom.btnSingleStop.disabled
  );
}

/** Shared single-scan UI teardown (loading / Stop / queue). */
function endSingleScanUi(): void {
  setLoading(false);
  syncSingleStopButton(false);
  stopQueuePoll();
  void updateQueueBadge();
}

function finishSingleScanCancelled(): void {
  endSingleScanUi();
  clearSingleScanTimer();

  const last = popupState.lastResultPayload;
  if (last && hasAnyPendingPeer(last)) {
    const finalized = finalizePendingOnUserCancel(last) as ScanResultPayload;
    popupState.lastResultPayload = finalized;
    renderResult(finalized);
    // Background owns the serialized context bridge, including abort finalization.
  }

  showCopyToast(t('scanStopped'));
  popupState.singleUserCancelled = false;
}

function finishBatchScanCancelled(): void {
  setLoading(false);
  stopQueuePoll();
  syncBatchStopButton(false);
  clearBatchPort();

  const exportRows = popupState.lastBatchExportRows.slice();
  const summaryRows = popupState.lastBatchSummaryRows.length
    ? popupState.lastBatchSummaryRows.slice()
    : exportRows;
  if (exportRows.length > 0) {
    void saveBatchSummary(summaryRows, exportRows);
  }

  // clearBatchScanUi wipes the line list — skip mark-then-clear (cancelled state would be invisible).
  clearBatchScanUi();
  showCopyToast(t('batchStopped'));
  popupState.batchUserCancelled = false;
}

function finalizeBatchScanInterrupted(
  items: BatchLineEl[],
  processedBatchIndexes: Set<number>,
  cancelledByUser: boolean,
  errorText?: string,
): void {
  if (cancelledByUser) {
    finishBatchScanCancelled();
    return;
  }

  setLoading(false);
  stopQueuePoll();
  syncBatchStopButton(false);
  clearBatchPort();
  void updateQueueBadge();
  markPendingBatchLinesCancelled(items, processedBatchIndexes);
  // Keep batch progress visible — do not hide resultWrap via showError.
  if (dom.errorMsg) {
    dom.errorMsg.textContent = errorText ?? t('errorBatchDisconnected');
    dom.errorMsg.hidden = false;
  }
  if (dom.resultWrap) {
    dom.resultWrap.hidden = false;
  }
  syncScanResultOpenClass();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = false;
  }
}

export function stopBatchScan(): void {
  if (!isBatchScanUiActive()) {
    return;
  }
  popupState.batchUserCancelled = true;
  popupState.scanSessionId += 1;

  const port = popupState.batchPort;
  clearBatchPort();
  if (port) {
    try {
      port.disconnect();
    } catch {
      /* ignore */
    }
  }

  finishBatchScanCancelled();
}

export function stopSingleScan(): void {
  if (!isSingleScanStopVisible()) {
    return;
  }
  popupState.singleUserCancelled = true;
  popupState.scanSessionId += 1;

  const port = popupState.singleScanPort;
  clearSingleScanPort();
  if (port) {
    try {
      port.disconnect();
    } catch {
      /* ignore */
    }
  }

  finishSingleScanCancelled();
}

export function runBatchScan(lines: string[], session: number): void {
  if (!dom.resultWrap || !dom.batchWrap || !dom.batchLinesEl || !dom.batchBarFill || !dom.batchProgressLabel) {
    return;
  }
  disconnectActiveSingleScanPort();
  syncSingleStopButton(false);
  disconnectActiveBatchPort();
  clearSingleScanTimer();
  popupState.singleUserCancelled = false;
  const total = lines.length;
  initBatchExport(lines);
  hideError();
  popupState.lastResultPayload = null;
  dom.resultWrap.hidden = false;
  if (dom.resultCard) {
    dom.resultCard.hidden = true;
  }
  syncScanResultOpenClass();
  dom.batchWrap.hidden = false;
  if (dom.btnBatchDownload) {
    dom.btnBatchDownload.hidden = true;
  }
  popupState.batchUserCancelled = false;
  syncBatchStopButton(true);
  clearElement(dom.batchLinesEl);
  setBatchProgress(0, total);

  const pendingLabel = t('batchPending');
  const items: BatchLineEl[] = lines.map((line, idx) => {
    const li = document.createElement('li') as BatchLineEl;
    li.className = 'batch-line';
    const lineText = document.createElement('span');
    lineText.className = 'batch-line-text';
    lineText.textContent = line;
    const st = document.createElement('span');
    st.className = 'batch-line-status is-pending';
    st.textContent = pendingLabel;
    li._lineTextEl = lineText;
    li._statusEl = st;
    li.appendChild(lineText);
    li.appendChild(st);
    li.dataset.index = String(idx);
    li.setAttribute('aria-label', `${line}, ${pendingLabel}`);
    return li;
  });
  appendFragment(dom.batchLinesEl, items);
  currentBatchProcessedIndexes = new Set<number>();

  setLoading(true);
  startQueuePoll();

  void wakeServiceWorkerThen().then((wakeErr) => {
    if (session !== popupState.scanSessionId) {
      return;
    }
    if (wakeErr) {
      setLoading(false);
      stopQueuePoll();
      syncBatchStopButton(false);
      resetBatchExport();
      clearBatchScanUi();
      showError(wakeErr.message || t('errorExtension'));
      return;
    }

    let completed = 0;
    let batchEndExpected = false;
    const processedBatchIndexes = currentBatchProcessedIndexes;
    const batchWallTimeoutMsValue = batchWallTimeoutMs(total);
    let batchTimedOut = false;
    const batchWallTimer = window.setTimeout(() => {
      if (session !== popupState.scanSessionId || batchEndExpected) {
        return;
      }
      batchTimedOut = true;
      batchEndExpected = true;
      try {
        sessionPort.finish();
      } catch {
        /* ignore */
      }
      finalizeBatchScanInterrupted(items, processedBatchIndexes, false);
      clearBatchPort();
    }, batchWallTimeoutMsValue);

    const clearBatchWallTimer = () => {
      window.clearTimeout(batchWallTimer);
    };

    const sessionPort = createBatchScanPortSession({
      isStale: () => session !== popupState.scanSessionId || batchTimedOut,
      onInvalidMessage: () => {
        if (session !== popupState.scanSessionId) {
          return;
        }
        clearBatchWallTimer();
        batchEndExpected = true;
        popupState.batchUserCancelled = false;
        sessionPort.finish();
        finalizeBatchScanInterrupted(items, processedBatchIndexes, false);
        clearBatchPort();
      },
      onDisconnect: () => {
        if (session !== popupState.scanSessionId) {
          return;
        }
        clearBatchWallTimer();
        if (batchEndExpected) {
          batchEndExpected = false;
          clearBatchPort();
          return;
        }
        if (popupState.batchUserCancelled) {
          popupState.batchUserCancelled = false;
          clearBatchPort();
          return;
        }
        finalizeBatchScanInterrupted(items, processedBatchIndexes, false);
        batchEndExpected = false;
      },
      onMessage: (msg) => {
        if (session !== popupState.scanSessionId) {
          return;
        }
        if (msg.type === 'BATCH_LINE') {
          const idx = Number(msg.index);
          if (!Number.isFinite(idx) || idx < 0 || idx >= total || processedBatchIndexes.has(idx)) {
            return;
          }
          processedBatchIndexes.add(idx);
          appendBatchSummaryRowFromMessage(msg as ScanResultPayload & { type?: string; index?: number });
          const li = items[idx];
          if (!li) {
            return;
          }
          completed += 1;
          setBatchProgress(completed, total);

          if (msg.status === 'empty') {
            setBatchLineStatus(li, t('batchEmpty'), 'is-empty');
            appendBatchExportRow(msg as ScanResultPayload, popupState.lastBatchSourceLines, idx);
            return;
          }
          if (msg.line) {
            const lineText = li._lineTextEl || li.querySelector('.batch-line-text');
            if (lineText) {
              lineText.textContent = msg.line;
            }
          }
          const lineMsg = msg as ScanResultPayload & { type: string };
          if (lineMsg.ok) {
            const tl = lineMsg.threatLevel || 'unknown';
            let cls = 'is-neutral';
            if (tl === 'clean') cls = 'is-clean';
            if (tl === 'malicious') cls = 'is-malicious';
            else if (tl === 'suspicious') cls = 'is-suspicious';
            setBatchLineStatus(li, threatLabelFromLevel(tl), cls);
          } else {
            const errText = resolveErrorMessage(lineMsg);
            setBatchLineStatus(li, errText, 'is-error');
            li.title = errText;
          }
          appendBatchExportRow(lineMsg, popupState.lastBatchSourceLines, idx);
        }
        if (msg.type === 'BATCH_DONE') {
          clearBatchWallTimer();
          batchEndExpected = true;
          popupState.batchUserCancelled = false;
          sessionPort.finish();
          setLoading(false);
          stopQueuePoll();
          syncBatchStopButton(false);
          clearBatchPort();
          void updateQueueBadge();
          void saveBatchSummary(
            popupState.lastBatchSummaryRows.length
              ? popupState.lastBatchSummaryRows
              : popupState.lastBatchExportRows,
            popupState.lastBatchExportRows,
          );
          collapseScanInput();
          if (dom.resultCard) {
            dom.resultCard.hidden = true;
          }
          if (popupState.lastBatchExportRows.length > 0) {
            syncBatchDownloadButton();
          }
          syncBatchDownloadButton();
        }
        if (msg.type === 'BATCH_ERROR') {
          clearBatchWallTimer();
          batchEndExpected = true;
          popupState.batchUserCancelled = false;
          sessionPort.finish();
          finalizeBatchScanInterrupted(
            items,
            processedBatchIndexes,
            false,
            resolveErrorMessage({
              error: msg.error || t('errorBatchFailed'),
              errorKey: msg.errorKey,
            }),
          );
          collapseScanInput();
          if (dom.resultCard) {
            dom.resultCard.hidden = true;
          }
          if (popupState.lastBatchExportRows.length > 0) {
            syncBatchDownloadButton();
          }
          syncBatchDownloadButton();
        }
      },
    });
    popupState.batchPort = sessionPort.port;

    sessionPort.postBatch({
      lines,
      stripNoise: true,
      batchUseAbuse: popupState.batchUseAbuse,
    });
  });
}
// Tek bir IoC'yi vt-single portu ile tarar ve dönen sonucu sonuç kartında gösterir.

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
    showError(t('errorScanTimeout'));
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
      showError(wakeErr.message || t('errorExtension'));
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

    function finalizePartialAsTerminal(errorKey?: string): void {
      awaitingFinal = false;
      if (popupState.singleScanPort === sessionHandle?.port) {
        clearSingleScanPort();
      }
      endSingleScanUi();
      const last = popupState.lastResultPayload;
      if (last && hasAnyPendingPeer(last)) {
        renderResult(
          finalizePendingScanPayload(
            last,
            errorKey ? { errorKey } : undefined,
          ) as ScanResultPayload,
        );
      }
    }

    sessionHandle = createSingleScanPortSession({
      isStale: () => session !== popupState.scanSessionId || didTimeout,
      onPhaseBTimeout: () => {
        // Final gelmezse partial'ı terminalize et — stuck pending spinner önle
        finalizePartialAsTerminal('errorPeerTimeout');
      },
      onInvalidMessage: () => {
        if (didTimeout || session !== popupState.scanSessionId) {
          return;
        }
        if (popupState.singleScanPort === sessionHandle?.port) {
          clearSingleScanPort();
        }
        // Zod parse fail — treat like an interrupted stream so UI does not stick loading.
        if (awaitingFinal || sawOkResult) {
          finalizePartialAsTerminal('errorNoResponse');
          return;
        }
        clearSingleScanTimer(session);
        endSingleScanUi();
        showError(t('errorNoResponse'));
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
        if (awaitingFinal || sawOkResult) {
          finalizePartialAsTerminal('errorPortDisconnected');
          return;
        }
        clearSingleScanTimer(session);
        endSingleScanUi();
        showError(t('errorExtension'));
      },
      onDecision: (decision) => {
        if (didTimeout || session !== popupState.scanSessionId) {
          return;
        }

        if (decision.kind === 'error_missing_result') {
          finishPort();
          clearSingleScanTimer(session);
          endSingleScanUi();
          showError(t('errorNoResponse'));
          return;
        }

        if (decision.kind === 'error_finish') {
          // Phase B / post-partial error: terminalize sticky pending like disconnect.
          if (awaitingFinal || sawOkResult) {
            clearSingleScanTimer(session);
            finishPort();
            finalizePartialAsTerminal(
              typeof (decision.result as { errorKey?: string } | null)?.errorKey === 'string'
                ? (decision.result as { errorKey: string }).errorKey
                : 'errorScanFailed',
            );
            void loadRecentList();
            collapseScanInput();
            return;
          }
          finishPort();
          clearSingleScanTimer(session);
          endSingleScanUi();
          void loadRecentList();
          showError(resolveErrorMessage(decision.result as ScanResultPayload));
          collapseScanInput();
          return;
        }

        if (decision.kind === 'apply_wait' || decision.kind === 'apply_finish') {
          const res = decision.result as ScanResultPayload;
          const isFirstResult = !sawOkResult;
          if (isFirstResult) {
            sawOkResult = true;
            clearSingleScanTimer(session);
            setLoading(false);
            // Phase B: Stop still visible — keep Scan disabled + busy until apply_finish.
            if (decision.kind === 'apply_wait' && dom.btnScan) {
              dom.btnScan.disabled = true;
              dom.btnScan.setAttribute('aria-busy', 'true');
            }
            stopQueuePoll();
            void updateQueueBadge();
            void loadRecentList();
          }
          // First partial must initialize and reveal the result card on both UI surfaces.
          // Later partials update peers + aggregate hero/verdict; final refreshes the whole card.
          if (decision.kind === 'apply_wait' && !isFirstResult) {
            popupState.lastResultPayload = res;
            if (res.presentation) {
              applyPresentationToFlatPayload(
                res as unknown as Record<string, unknown>,
                res.presentation as Parameters<typeof applyPresentationToFlatPayload>[1],
              );
            }
            // Keep peer cards streaming; also refresh aggregate surfaces mid-stream.
            mountPeerSlots(res);
            renderPeerThreatCards(res);
            dom.resultCard?.setAttribute(
              'data-level',
              normalizeUiThreatLevel(res.threatLevel),
            );
            renderHeroFromPayload(res);
            renderThreatDashboard(res);
            syncResultFooterLinks(res);
          } else {
            renderResult(res);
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
