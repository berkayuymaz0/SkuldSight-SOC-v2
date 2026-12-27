// vt-batch port controller — batch scan run/stop/finalize.

import { t } from '@/i18n';
import {
  BATCH_SILENCE_TIMEOUT_MS,
  bumpSessionAndDisconnect,
  createBatchScanPortSession,
} from '@/shared/scan';
import { saveScanDraft } from '@/shared/scan/input-draft';
import { batchMinutes, readVtPacing } from '@/shared/scan/vt-pace';
import type { IntegrationRateLimitConfig } from '@/shared/rate-limits';

import { startQueuePoll, stopQueuePoll, updateQueueBadge } from '@/ui/popup/result';
import {
  appendFragment,
  clearElement,
  collapseScanInput,
  hideError,
  setErrorText,
  setLoading,
  setScanInputExpanded,
  showCopyToast,
  showError,
  syncScanResultOpenClass,
  wakeServiceWorkerThen,
} from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { updateScanCompactPreview, updateScanQuotaHint } from '@/ui/popup/helpers/scan-form';
import { dom, isSidepanel, popupState, type BatchLineEl, type ScanResultPayload } from '@/ui/popup/state';

import { appendBatchExportRow, appendBatchSummaryRowFromMessage, initBatchExport } from './batch-csv';
import { saveBatchSummary } from './batch-history';
import { closeBatchLineDetail, openBatchLineDetail } from './batch-line-detail';
import {
  createBatchLine,
  paintBatchFilters,
  paintBatchResult,
  resetBatchView,
  setBatchNote,
  syncBatchRetryButton,
} from './batch-view';
import { syncBatchDownloadButton } from './file-input';
import { noteScanned } from '@/ui/popup/scanned-iocs';
import { clearBatchPort, clearSingleScanTimer, disconnectActiveSingleScanPort } from './scan-lifecycle';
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

function unscannedLines(): string[] {
  const done = getCurrentBatchProcessedIndexes();
  return popupState.lastBatchSourceLines.filter((_line, idx) => !done.has(idx));
}

/** What is still to be scanned is the draft: a popup that closes mid-run opens with it. */
function saveUnscannedDraft(): void {
  // Text of the user's own waits in the input; that draft wins.
  if (popupState.inputHasDraft) {
    return;
  }
  void saveScanDraft(unscannedLines().join('\n')).catch((err) => logPopupError('popup:batchDraft', err));
}

/** Lines that were not scanned go back into the input, after anything waiting there. */
function returnUnscannedLines(): number {
  const rest = unscannedLines();
  if (rest.length && dom.input) {
    const typed = popupState.inputHasDraft ? dom.input.value.trim() : '';
    dom.input.value = [typed, ...rest].filter(Boolean).join('\n');
    popupState.inputHasDraft = true;
    void saveScanDraft(dom.input.value).catch((err) => logPopupError('popup:batchDraft', err));
    updateScanCompactPreview();
    void updateScanQuotaHint();
    setScanInputExpanded(true);
  }
  return rest.length;
}

/** Ends a run early: finished rows and their CSV stay, the rest returns to the input. */
function endBatchEarly(message: unknown): void {
  closeBatchLineDetail();
  setLoading(false);
  stopQueuePoll();
  syncBatchStopButton(false);
  clearBatchPort();
  void updateQueueBadge();

  const done = getCurrentBatchProcessedIndexes();
  if (popupState.lastBatchSummaryRows.length) {
    void saveBatchSummary(popupState.lastBatchSummaryRows.slice(), popupState.lastBatchExportRows.slice())
      .catch((err) => logPopupError('popup:batchSave', err));
  }
  if (done.size === 0) {
    const lines = popupState.lastBatchSourceLines;
    const typed = popupState.inputHasDraft ? (dom.input?.value ?? '') : '';
    clearBatchScanUi();
    popupState.lastBatchSourceLines = lines;
    if (dom.input && typed) dom.input.value = typed;
    returnUnscannedLines();
    popupState.lastBatchSourceLines = [];
  } else {
    markPendingBatchLinesCancelled(Array.from(dom.batchLinesEl?.children ?? []) as BatchLineEl[], done);
    const n = returnUnscannedLines();
    setBatchNote(n ? () => t('batchReturned', { n }) : null);
    syncBatchRetryButton(false);
    if (dom.resultWrap) dom.resultWrap.hidden = false;
    if (dom.batchWrap) dom.batchWrap.hidden = false;
    syncScanResultOpenClass();
    syncBatchDownloadButton();
  }
  if (message) {
    setErrorText(message);
  }
}

export function stopBatchScan(): void {
  if (!isBatchScanUiActive()) {
    return;
  }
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
  endBatchEarly(null);
  showCopyToast(t('batchStopped'));
}

/** Time left, the pause for VirusTotal, and what closing the popup would do. */
function paintRunningNote(total: number, pacing: IntegrationRateLimitConfig | null, resumeAt?: number): void {
  setBatchNote(() => {
    const left = total - getCurrentBatchProcessedIndexes().size;
    const minutes = pacing ? batchMinutes(left, pacing) : 0;
    return [
      resumeAt
        ? t('batchWaitingVt', { time: new Date(resumeAt).toLocaleTimeString([], { timeStyle: 'medium' }) })
        : '',
      minutes >= 1 ? t('batchTimeLeft', { n: Math.ceil(minutes) }) : '',
      minutes >= 1 && !isSidepanel() ? t('batchKeepOpen') : '',
    ].filter(Boolean).join(' ');
  });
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
  syncBatchStopButton(true);
  clearElement(dom.batchLinesEl);
  setBatchProgress(0, total);
  const items = lines.map(createBatchLine);
  appendFragment(dom.batchLinesEl, items);
  const processed = new Set<number>();
  setCurrentBatchProcessedIndexes(processed);
  resetBatchView();
  saveUnscannedDraft();

  let pacing: IntegrationRateLimitConfig | null = null;
  void readVtPacing()
    .then((value) => {
      pacing = value;
      if (session === popupState.scanSessionId && isBatchScanUiActive()) paintRunningNote(total, pacing);
    })
    .catch((err) => logPopupError('popup:batchPacing', err));

  setLoading(true);
  startQueuePoll();

  void wakeServiceWorkerThen().then((wakeErr) => {
    if (session !== popupState.scanSessionId) {
      return;
    }
    if (wakeErr) {
      endBatchEarly(null);
      showError(() => wakeErr.message || t('errorExtension'));
      return;
    }

    let ended = false;
    let silenceTimer: ReturnType<typeof setTimeout> | undefined;
    const isStale = (): boolean => ended || session !== popupState.scanSessionId;
    /** Closes the run once; false when it was over already. */
    const end = (): boolean => {
      clearTimeout(silenceTimer);
      if (isStale()) return false;
      ended = true;
      sessionPort.finish();
      return true;
    };
    const interrupted = (): void => {
      if (end()) endBatchEarly(() => t('errorBatchDisconnected'));
    };
    const heard = (): void => {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(interrupted, BATCH_SILENCE_TIMEOUT_MS);
    };

    const sessionPort = createBatchScanPortSession({
      isStale,
      onInvalidMessage: interrupted,
      onDisconnect: interrupted,
      onMessage: (msg) => {
        if (isStale()) {
          clearTimeout(silenceTimer);
          return;
        }
        heard();
        if (msg.type === 'BATCH_WAIT') {
          paintRunningNote(total, pacing, msg.resumeAt);
          return;
        }
        if (msg.type === 'BATCH_LINE') {
          const idx = msg.index;
          const li = items[idx];
          if (!li || processed.has(idx)) {
            return;
          }
          processed.add(idx);
          // Wire nests scan payload under `result` (aligned with SCAN_RESULT); flatten for UI/CSV.
          const lineMsg = {
            type: 'BATCH_LINE' as const,
            index: idx,
            total: msg.total,
            status: msg.status,
            raw: msg.raw,
            line: msg.line,
            ...(msg.result ?? {}),
          } as ScanResultPayload & { type: string; status?: string; line?: string };
          appendBatchSummaryRowFromMessage(lineMsg);
          appendBatchExportRow(lineMsg, popupState.lastBatchSourceLines, idx);
          noteScanned(lineMsg);
          paintBatchResult(li, lineMsg, (from) => openBatchLineDetail(msg.result as ScanResultPayload, from));
          setBatchProgress(processed.size, total);
          paintBatchFilters();
          paintRunningNote(total, pacing);
          saveUnscannedDraft();
          return;
        }
        if (!end()) return;
        if (msg.type === 'BATCH_ERROR') {
          endBatchEarly(() => ({ error: msg.error || t('errorBatchFailed'), errorKey: msg.errorKey }));
          return;
        }
        if (msg.stopped === 'vtQuota') {
          endBatchEarly(() => t('batchVtQuota'));
          return;
        }
        setLoading(false);
        stopQueuePoll();
        syncBatchStopButton(false);
        clearBatchPort();
        setBatchNote(null);
        syncBatchRetryButton(false);
        void updateQueueBadge();
        void saveBatchSummary(popupState.lastBatchSummaryRows, popupState.lastBatchExportRows)
          .catch((err) => logPopupError('popup:batchSave', err));
        if (!popupState.batchDetailOpen) {
          collapseScanInput();
          if (dom.resultCard) {
            dom.resultCard.hidden = true;
          }
        }
        syncBatchDownloadButton();
      },
    });
    popupState.batchPort = sessionPort.port;
    heard();

    sessionPort.postBatch({
      lines,
      stripNoise: true,
      batchUseAbuse: popupState.batchUseAbuse,
      batchId: popupState.batchRunId,
      fileName: popupState.lastImportedFileName,
    });
  });
}
