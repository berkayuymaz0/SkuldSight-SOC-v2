// vt-single ve vt-batch portları üzerinden tarama istekleri.

import { t } from '@/i18n';

import {
  renderResult,
  startQueuePoll,
  stopQueuePoll,
  threatLabelFromLevel,
  updateQueueBadge,
} from '@/ui/popup/result';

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
} from './scan-lifecycle';

function syncBatchStopButton(running: boolean): void {
  if (!dom.btnBatchStop) {
    return;
  }
  dom.btnBatchStop.hidden = !running;
  dom.btnBatchStop.disabled = !running;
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

function clearBatchScanUi(): void {
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  if (dom.batchLinesEl) {
    clearElement(dom.batchLinesEl);
  }
  if (dom.batchBarFill) {
    dom.batchBarFill.style.width = '0%';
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
  popupState.lastResultPayload = null;
  if (dom.input) {
    dom.input.value = '';
    updateScanCompactPreview();
  }
  setFileActionMode('load');
  resetBatchExport();
  setScanInputExpanded(true);
  hideError();
}

function isBatchScanUiActive(): boolean {
  return !!(dom.btnBatchStop && !dom.btnBatchStop.hidden);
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

  clearBatchScanUi();
  showCopyToast(t('batchStopped'));
  popupState.batchUserCancelled = false;
}

function finalizeBatchScanInterrupted(
  items: BatchLineEl[],
  processedBatchIndexes: Set<number>,
  cancelledByUser: boolean,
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
  showError(t('errorBatchDisconnected'));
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

export function runBatchScan(lines: string[], session: number): void {
  if (!dom.resultWrap || !dom.batchWrap || !dom.batchLinesEl || !dom.batchBarFill || !dom.batchProgressLabel) {
    return;
  }
  disconnectActiveSingleScanPort();
  disconnectActiveBatchPort();
  clearSingleScanTimer();
  const total = lines.length;
  initBatchExport(lines);
  hideError();
  popupState.lastResultPayload = null;
  dom.resultWrap.hidden = false;
  if (dom.resultCard) {
    dom.resultCard.hidden = true;
  }
  dom.batchWrap.hidden = false;
  if (dom.btnBatchDownload) {
    dom.btnBatchDownload.hidden = true;
  }
  popupState.batchUserCancelled = false;
  syncBatchStopButton(true);
  clearElement(dom.batchLinesEl);
  dom.batchBarFill.style.width = '0%';
  dom.batchProgressLabel.textContent = `0 / ${total}`;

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

    const port = chrome.runtime.connect({ name: 'vt-batch' });
    popupState.batchPort = port;
    let completed = 0;
    let batchEndExpected = false;
    const processedBatchIndexes = new Set<number>();

    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (session !== popupState.scanSessionId) {
        return;
      }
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
    });

    port.onMessage.addListener((msg: ScanResultPayload & { type?: string; index?: number }) => {
      if (session !== popupState.scanSessionId || !msg?.type) {
        return;
      }
      if (msg.type === 'BATCH_LINE') {
        const idx = Number(msg.index);
        if (!Number.isFinite(idx) || idx < 0 || idx >= total || processedBatchIndexes.has(idx)) {
          return;
        }
        processedBatchIndexes.add(idx);
        appendBatchSummaryRowFromMessage(msg);
        const li = items[idx];
        if (!li) {
          return;
        }
        completed += 1;
        const frac = total ? Math.round((completed / total) * 100) : 100;
        dom.batchBarFill!.style.width = `${frac}%`;
        dom.batchProgressLabel!.textContent = `${completed} / ${total}`;

        if (msg.status === 'empty') {
          setBatchLineStatus(li, t('batchEmpty'), 'is-empty');
          appendBatchExportRow(msg, popupState.lastBatchSourceLines, idx);
          return;
        }
        if (msg.line) {
          const lineText = li._lineTextEl || li.querySelector('.batch-line-text');
          if (lineText) {
            lineText.textContent = msg.line;
          }
        }
        if (msg.ok) {
          const tl = msg.threatLevel || 'clean';
          let cls = 'is-clean';
          if (tl === 'malicious') cls = 'is-malicious';
          else if (tl === 'suspicious') cls = 'is-suspicious';
          setBatchLineStatus(li, threatLabelFromLevel(tl), cls);
        } else {
          const errText = resolveErrorMessage(msg);
          setBatchLineStatus(li, errText, 'is-error');
          li.title = errText;
        }
        appendBatchExportRow(msg, popupState.lastBatchSourceLines, idx);
      }
      if (msg.type === 'BATCH_DONE') {
        batchEndExpected = true;
        popupState.batchUserCancelled = false;
        port.disconnect();
        setLoading(false);
        stopQueuePoll();
        syncBatchStopButton(false);
        clearBatchPort();
        void updateQueueBadge();
        void saveBatchSummary(
          popupState.lastBatchSummaryRows.length ? popupState.lastBatchSummaryRows : popupState.lastBatchExportRows,
          popupState.lastBatchExportRows,
        );
        collapseScanInput();
        if (dom.resultCard) {
          dom.resultCard.hidden = true;
        }
        if (popupState.lastBatchExportRows.length > 0) {
          setFileActionMode('download');
        }
        syncBatchDownloadButton();
      }
      if (msg.type === 'BATCH_ERROR') {
        batchEndExpected = true;
        popupState.batchUserCancelled = false;
        port.disconnect();
        setLoading(false);
        stopQueuePoll();
        syncBatchStopButton(false);
        clearBatchPort();
        void updateQueueBadge();
        showError(msg.error || t('errorBatchFailed'));
        collapseScanInput();
        if (dom.resultCard) {
          dom.resultCard.hidden = true;
        }
        if (popupState.lastBatchExportRows.length > 0) {
          setFileActionMode('download');
        }
        syncBatchDownloadButton();
      }
    });

    port.postMessage({
      type: 'SCAN_BATCH',
      lines,
      stripNoise: true,
      skipIntegrationIds: popupState.batchUseAbuse ? undefined : ['abuse'],
    });
  });
}
// Tek bir IoC'yi vt-single portu ile tarar ve dönen sonucu sonuç kartında gösterir.

export function runSingleScan(line: string, session: number): void {
  disconnectActiveBatchPort();
  disconnectActiveSingleScanPort();
  resetBatchExport();
  hideError();
  if (dom.resultWrap) {
    dom.resultWrap.hidden = true;
  }
  if (dom.resultCard) {
    dom.resultCard.hidden = false;
  }
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  setLoading(true);
  startQueuePoll();
  // Önceki session timer'ını da temizle (session-scoped clear yeni id ile eşleşmez).
  clearSingleScanTimer();
  let didTimeout = false;
  let port: chrome.runtime.Port | null = null;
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
    setLoading(false);
    stopQueuePoll();
    void updateQueueBadge();
    showError(t('errorScanTimeout'));
    collapseScanInput();
    try {
      port?.disconnect();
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
      setLoading(false);
      stopQueuePoll();
      showError(wakeErr.message || t('errorExtension'));
      return;
    }

    let portFinished = false;
    let sawOkResult = false;
    let awaitingFinal = false;
    let phaseBWatchdog: number | null = null;
    const PHASE_B_TIMEOUT_MS = 45_000;

    function clearPhaseBWatchdog(): void {
      if (phaseBWatchdog != null) {
        window.clearTimeout(phaseBWatchdog);
        phaseBWatchdog = null;
      }
    }

    function finishPort(): void {
      portFinished = true;
      awaitingFinal = false;
      clearPhaseBWatchdog();
      if (popupState.singleScanPort === port) {
        clearSingleScanPort();
      }
      try {
        port?.disconnect();
      } catch {
        /* ignore */
      }
    }

    function armPhaseBWatchdog(): void {
      clearPhaseBWatchdog();
      phaseBWatchdog = window.setTimeout(() => {
        phaseBWatchdog = null;
        if (portFinished || session !== popupState.scanSessionId || didTimeout) {
          return;
        }
        // Final gelmezse partial sonucu final say — stuck loading/pending önle
        awaitingFinal = false;
        finishPort();
        setLoading(false);
        stopQueuePoll();
        void updateQueueBadge();
      }, PHASE_B_TIMEOUT_MS);
    }

    port = chrome.runtime.connect({ name: 'vt-single' });
    popupState.singleScanPort = port;
    port.onMessage.addListener(
      (msg: { type?: string; result?: ScanResultPayload; phase?: 'sync' | 'final' }) => {
        if (!msg || msg.type !== 'SCAN_RESULT' || didTimeout) {
          return;
        }
        const res = msg.result;
        const phase = msg.phase ?? 'final';
        if (session !== popupState.scanSessionId) {
          return;
        }

        if (!res) {
          if (phase === 'final') {
            finishPort();
            clearSingleScanTimer(session);
            setLoading(false);
            stopQueuePoll();
            void updateQueueBadge();
            showError(t('errorNoResponse'));
          }
          return;
        }

        if (!res.ok) {
          // Phase B beklenirken portu öldürme — partial UI / final bekle
          if (res.asyncPeersPending === true && phase !== 'final') {
            awaitingFinal = true;
            if (!sawOkResult) {
              sawOkResult = true;
              clearSingleScanTimer(session);
              setLoading(false);
              stopQueuePoll();
              void updateQueueBadge();
              void loadRecentList();
            }
            renderResult(res);
            armPhaseBWatchdog();
            return;
          }
          finishPort();
          clearSingleScanTimer(session);
          setLoading(false);
          stopQueuePoll();
          void updateQueueBadge();
          void loadRecentList();
          showError(resolveErrorMessage(res));
          collapseScanInput();
          return;
        }

        // Sync veya final başarı — render; yalnızca final'da port kapat
        if (!sawOkResult) {
          sawOkResult = true;
          clearSingleScanTimer(session);
          setLoading(false);
          stopQueuePoll();
          void updateQueueBadge();
          void loadRecentList();
        }
        renderResult(res);

        if (phase === 'final') {
          finishPort();
        } else if (res.asyncPeersPending === true) {
          awaitingFinal = true;
          armPhaseBWatchdog();
        } else {
          finishPort();
        }
      },
    );
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (popupState.singleScanPort === port) {
        clearSingleScanPort();
      }
      clearPhaseBWatchdog();
      if (didTimeout || session !== popupState.scanSessionId || portFinished || sawOkResult) {
        return;
      }
      if (awaitingFinal) {
        return;
      }
      clearSingleScanTimer(session);
      setLoading(false);
      stopQueuePoll();
      void updateQueueBadge();
      showError(t('errorExtension'));
    });
    port.postMessage({ type: 'SCAN_SINGLE', payload: line, stripNoise: true, source: 'popup' });
  });
}
