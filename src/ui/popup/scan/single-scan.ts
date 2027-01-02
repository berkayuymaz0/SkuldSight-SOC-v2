// Tek IoC giriş doğrulama ve tarama akışı başlatma.

import { t } from '@/i18n';

import { saveScanDraft } from '@/shared/scan/input-draft';
import { exactCve } from '@/shared/vulns';
import { isPrivateIpInput, isRecognizedIoc, parseScanInput } from '@/shared/scan/input-lines';

import {
  closeResult,
  dismissScanResultView,
  forgetPinnedResult,
  stopQueuePoll,
} from '@/ui/popup/result';

import { dom, popupState } from '@/ui/popup/state';

import { isScanBusy, setScanInputExpanded, showCopyToast, showInputError } from '@/ui/popup/helpers';

import { logPopupError } from '@/ui/popup/helpers/safe-log';

import { showNoteWithoutResult } from '@/ui/popup/result/note-block';

import { showVulnTab } from '@/ui/popup/vulns/show';

import { closeBatchLineDetail } from './batch-line-detail';

import { failedBatchLines } from './batch-view';

import { setFileActionMode, validateBatchLines } from './file-input';

import { runBatchScan, runSingleScan, stopBatchScan, stopSingleScan } from './port-client';

import { cancelInFlightScans, setSingleStopRunning } from './scan-lifecycle';

function isBatchScanStopVisible(): boolean {
  return Boolean(dom.btnBatchStop && !dom.btnBatchStop.hidden);
}

function isSingleScanStopVisible(): boolean {
  return Boolean(dom.btnSingleStop && !dom.btnSingleStop.hidden && !dom.btnSingleStop.disabled);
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
  if (popupState.batchDetailOpen) {
    closeBatchLineDetail();
    return;
  }
  forgetPinnedResult();
  cancelInFlightScanUi();
  closeResult();
}

/** Escape: only a finished result on the Scan tab; a running scan is stopped with its button. */
export function handleEscape(): boolean {
  if (popupState.activeTab !== 'scan' || !dom.resultWrap || dom.resultWrap.hidden) {
    return false;
  }
  if (popupState.batchDetailOpen) {
    closeBatchLineDetail();
    return true;
  }
  if (isBatchScanStopVisible() || isSingleScanStopVisible() || isScanBusy()) {
    return false;
  }
  forgetPinnedResult();
  expandScanInput();
  return true;
}

export function expandScanInput(): void {
  if (isBatchScanStopVisible()) {
    // The list was only folded away; opening it again must not stop the batch.
    setScanInputExpanded(true);
    return;
  }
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

/**
 * Scans values chosen on screen (page list, failed lines, saved rows) instead of typed ones.
 * One value opens the single result, more start a batch. False while another scan runs.
 */
export function scanValues(values: readonly string[]): boolean {
  if (isScanBusy()) {
    showCopyToast(t('scanBusyNotice'));
    return false;
  }
  if (!values.length || !dom.input) {
    return false;
  }
  // Text typed on the Scan tab and not scanned yet is not ours to throw away.
  const typed = popupState.inputHasDraft ? dom.input.value : '';
  dom.input.value = values.join('\n');
  popupState.inputHasDraft = true;
  runScan();
  if (typed.trim()) {
    dom.input.value = typed;
    popupState.inputHasDraft = true;
    void saveScanDraft(typed).catch((err) => logPopupError('popup:draftSave', err));
  }
  return true;
}

export function retryFailedBatchLines(): void {
  scanValues(failedBatchLines());
}

export function runScan(): void {
  if (isScanBusy()) {
    return;
  }
  const { lines, duplicates } = parseScanInput(dom.input?.value || '');
  dismissScanResultView();

  const reject = (message: () => string): void => {
    cancelInFlightScans();
    stopQueuePoll();
    showInputError(message);
  };
  if (lines.length === 0) {
    reject(() => t('errorEmptyIoc'));
    return;
  }
  const limitCheck = validateBatchLines(lines);
  if (!limitCheck.ok) {
    reject(() => t(limitCheck.errorKey, limitCheck.errorVars));
    return;
  }
  const cve = lines.length === 1 ? exactCve(lines[0]!) : '';
  if (cve) {
    cancelInFlightScans();
    stopQueuePoll();
    if (dom.input) dom.input.value = '';
    popupState.inputHasDraft = false;
    void saveScanDraft('').catch((err) => logPopupError('popup:draftClear', err));
    showVulnTab(cve);
    return;
  }
  if (lines.length === 1 && !isRecognizedIoc(lines[0]!)) {
    const value = lines[0]!;
    reject(() => t('errorInvalidIoc', { value: value.length > 60 ? `${value.slice(0, 57)}…` : value }));
    return;
  }
  if (lines.length === 1 && isPrivateIpInput(lines[0]!)) {
    reject(() => t('errorPrivateIp'));
    showNoteWithoutResult(lines[0]!);
    return;
  }

  popupState.inputHasDraft = false;
  // Deleted by the first result (batch: by its last line), so a popup that closes loses nothing.
  void saveScanDraft(lines.join('\n')).catch((err) => logPopupError('popup:draftSave', err));
  popupState.batchDuplicates = duplicates;
  popupState.scanSessionId += 1;
  const session = popupState.scanSessionId;
  if (lines.length === 1) {
    runSingleScan(lines[0]!, session);
  } else {
    runBatchScan(lines, session);
  }
}
