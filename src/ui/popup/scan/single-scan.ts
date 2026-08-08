// Tek IoC giriş doğrulama ve tarama akışı başlatma.

import { t } from '@/i18n';

import { closeResult, dismissScanResultView, stopQueuePoll } from '@/ui/popup/result';

import { dom, popupState } from '@/ui/popup/state';

import { isScanBusy, setScanInputExpanded, showError } from '@/ui/popup/helpers';

import { setFileActionMode, validateBatchLines } from './file-input';

import { runBatchScan, runSingleScan, stopBatchScan, stopSingleScan } from './port-client';

import { cancelInFlightScans, setSingleStopRunning } from './scan-lifecycle';

function isBatchScanStopVisible(): boolean {
  return Boolean(dom.btnBatchStop && !dom.btnBatchStop.hidden);
}

function isSingleScanStopVisible(): boolean {
  return Boolean(
    dom.btnSingleStop &&
      !dom.btnSingleStop.disabled &&
      !dom.btnSingleStop.classList.contains('is-slot-reserved'),
  );
}

/** Cancel in-flight scan the same way Escape / expand does (Stop-aware). */
export function cancelInFlightScanUi(): void {
  if (isBatchScanStopVisible()) {
    stopBatchScan();
  } else if (isSingleScanStopVisible()) {
    stopSingleScan();
  } else {
    cancelInFlightScans();
  }
}

/** Result card X — must cancel Phase B / Stop, not only hide the card. */
export function closeResultAndCancel(): void {
  cancelInFlightScanUi();
  closeResult();
}

export function expandScanInput(): void {
  // Escape / collapse must cancel in-flight work — hiding UI alone leaves the
  // port alive so a late partial/final can reopen pending result chrome.
  cancelInFlightScanUi();
  dismissScanResultView();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  if (dom.btnBatchDownload) {
    dom.btnBatchDownload.hidden = true;
  }
  if (dom.btnBatchStop) {
    dom.btnBatchStop.hidden = true;
    dom.btnBatchStop.disabled = true;
  }
  setSingleStopRunning(false);
  setFileActionMode('load');
  setScanInputExpanded(true);
  dom.input?.focus();
}

export function getLinesFromInput(): string[] {
  const raw = dom.input?.value || '';
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

export function runScan(): void {
  if (isScanBusy() || !popupState.vtKeyReady) {
    return;
  }
  const lines = getLinesFromInput();
  dismissScanResultView();
  popupState.recentOpenRequestId += 1;

  if (lines.length === 0) {
    cancelInFlightScans();
    stopQueuePoll();
    showError(t('errorEmptyIoc'));
    return;
  }
  const limitCheck = validateBatchLines(lines);
  if (!limitCheck.ok) {
    cancelInFlightScans();
    stopQueuePoll();
    showError(t(limitCheck.errorKey, limitCheck.errorVars));
    return;
  }

  popupState.scanSessionId += 1;
  const session = popupState.scanSessionId;
  if (lines.length === 1) {
    runSingleScan(lines[0]!, session);
  } else {
    runBatchScan(lines, session);
  }
}

