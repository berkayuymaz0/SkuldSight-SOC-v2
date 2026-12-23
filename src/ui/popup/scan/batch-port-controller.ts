// vt-batch port controller — batch scan run/stop/finalize.

import { t } from '@/i18n';
import {
  batchWallTimeoutMs,
  bumpSessionAndDisconnect,
  createBatchScanPortSession,
} from '@/shared/scan';

import {
  startQueuePoll,
  stopQueuePoll,
  threatLabelFromLevel,
  updateQueueBadge,
} from '@/ui/popup/result';
import {
  appendFragment,
  clearElement,
  collapseScanInput,
  hideError,
  resolveErrorMessage,
  setErrorText,
  setLoading,
  showCopyToast,
  showError,
  syncScanResultOpenClass,
  wakeServiceWorkerThen,
} from '@/ui/popup/helpers';
import { dom, popupState, type BatchLineEl, type ScanResultPayload } from '@/ui/popup/state';

import {
  appendBatchExportRow,
  appendBatchSummaryRowFromMessage,
  initBatchExport,
  resetBatchExport,
  setBatchLineStatus,
} from './batch-csv';
import { saveBatchSummary } from './batch-history';
import { closeBatchLineDetail, openBatchLineDetail } from './batch-line-detail';
import { syncBatchDownloadButton } from './file-input';
import {
  clearBatchPort,
  clearSingleScanTimer,
  disconnectActiveSingleScanPort,
} from './scan-lifecycle';
import {
  clearBatchScanUi,
  disconnectActiveBatchPort,
  getCurrentBatchProcessedIndexes,
  isBatchScanUiActive,
  markPendingBatchLinesCancelled,
  setBatchProgress,
  setCurrentBatchProcessedIndexes,
  syncBatchStopButton,
  syncSingleStopButton,
} from './scan-ui-binder';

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
  errorSource: unknown = () => t('errorBatchDisconnected'),
): void {
  if (cancelledByUser) {
    finishBatchScanCancelled();
    return;
  }

  closeBatchLineDetail();
  setLoading(false);
  stopQueuePoll();
  syncBatchStopButton(false);
  clearBatchPort();
  if (popupState.lastBatchSummaryRows.length) {
    void saveBatchSummary(popupState.lastBatchSummaryRows, popupState.lastBatchExportRows);
  }
  void updateQueueBadge();
  markPendingBatchLinesCancelled(items, processedBatchIndexes);
  // Keep batch progress visible — do not hide resultWrap via showError.
  setErrorText(errorSource);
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
  // bump session ⇒ disconnect (shared cancel façade; BG aborts on disconnect).
  bumpSessionAndDisconnect({
    bumpSession: () => {
      popupState.scanSessionId += 1;
    },
    takePort: () => {
      const port = popupState.batchPort;
      clearBatchPort();
      return port;
    },
  });

  finishBatchScanCancelled();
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

  const items: BatchLineEl[] = lines.map((line, idx) => {
    const li = document.createElement('li') as BatchLineEl;
    li.className = 'batch-line';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'batch-line-btn';
    btn.disabled = true;
    const lineText = document.createElement('span');
    lineText.className = 'batch-line-text';
    lineText.textContent = line;
    const st = document.createElement('span');
    li._buttonEl = btn;
    li._lineTextEl = lineText;
    li._statusEl = st;
    setBatchLineStatus(li, () => t('batchPending'), 'is-pending');
    btn.append(lineText, st);
    li.appendChild(btn);
    li.dataset.index = String(idx);
    return li;
  });
  appendFragment(dom.batchLinesEl, items);
  setCurrentBatchProcessedIndexes(new Set<number>());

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
      showError(() => wakeErr.message || t('errorExtension'));
      return;
    }

    let completed = 0;
    let batchEndExpected = false;
    const processedBatchIndexes = getCurrentBatchProcessedIndexes();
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
          // Wire nests scan payload under `result` (aligned with SCAN_RESULT); flatten for UI/CSV.
          const lineMsg = {
            type: 'BATCH_LINE' as const,
            index: msg.index,
            total: msg.total,
            status: msg.status,
            raw: msg.raw,
            line: msg.line,
            ...(msg.result ?? {}),
          } as ScanResultPayload & {
            type: string;
            index?: number;
            status?: string;
            raw?: string;
            line?: string;
          };
          appendBatchSummaryRowFromMessage(lineMsg);
          const li = items[idx];
          if (!li) {
            return;
          }
          completed += 1;
          setBatchProgress(completed, total);

          if (lineMsg.status === 'empty') {
            setBatchLineStatus(li, () => t('batchEmpty'), 'is-empty');
            appendBatchExportRow(lineMsg, popupState.lastBatchSourceLines, idx);
            return;
          }
          if (lineMsg.line) {
            const lineText = li._lineTextEl || li.querySelector('.batch-line-text');
            if (lineText) {
              lineText.textContent = lineMsg.line;
            }
          }
          if (lineMsg.ok) {
            const tl = lineMsg.threatLevel || 'unknown';
            let cls = 'is-neutral';
            if (tl === 'clean') cls = 'is-clean';
            if (tl === 'malicious') cls = 'is-malicious';
            else if (tl === 'suspicious') cls = 'is-suspicious';
            setBatchLineStatus(li, () => threatLabelFromLevel(tl), cls);
            const btn = li._buttonEl;
            if (btn && msg.result) {
              const payload = msg.result as ScanResultPayload;
              btn.disabled = false;
              btn.title = t('batchLineOpen');
              btn.addEventListener('click', () => openBatchLineDetail(payload, btn));
            }
          } else {
            setBatchLineStatus(li, () => resolveErrorMessage(lineMsg), 'is-error');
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
          if (!popupState.batchDetailOpen) {
            collapseScanInput();
            if (dom.resultCard) {
              dom.resultCard.hidden = true;
            }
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
            () => ({
              error: msg.error || t('errorBatchFailed'),
              errorKey: msg.errorKey,
            }),
          );
          collapseScanInput();
          if (dom.resultCard) {
            dom.resultCard.hidden = true;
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
      batchId: popupState.batchRunId,
      fileName: popupState.lastImportedFileName,
    });
  });
}
