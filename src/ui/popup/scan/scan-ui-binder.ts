// Shared popup scan UI helpers used by single/batch port controllers.

import { t } from '@/i18n';
import {
  clearElement,
  hideError,
  setLoading,
  setScanInputExpanded,
  syncScanResultOpenClass,
} from '@/ui/popup/helpers';
import { updateScanCompactPreview } from '@/ui/popup/helpers/scan-form';
import { stopQueuePoll, updateQueueBadge } from '@/ui/popup/result';
import { dom, popupState, type BatchLineEl } from '@/ui/popup/state';

import { resetBatchExport, setBatchLineStatus } from './batch-csv';
import { repaintBatchView, resetBatchView } from './batch-view';
import { setFileActionMode } from './file-input';
import {
  disconnectActiveBatchPort as disconnectBatchPortBase,
  setSingleStopRunning,
} from './scan-lifecycle';

/** Aktif batch satır index'leri — interrupt yolunda pending → cancelled. */
let currentBatchProcessedIndexes: Set<number> = new Set();

export function getCurrentBatchProcessedIndexes(): Set<number> {
  return currentBatchProcessedIndexes;
}

export function setCurrentBatchProcessedIndexes(next: Set<number>): void {
  currentBatchProcessedIndexes = next;
}

export function syncBatchStopButton(running: boolean): void {
  if (!dom.btnBatchStop) {
    return;
  }
  dom.btnBatchStop.hidden = !running;
  dom.btnBatchStop.disabled = !running;
  dom.btnBatchStop.setAttribute('aria-hidden', running ? 'false' : 'true');
}

export function syncSingleStopButton(running: boolean): void {
  setSingleStopRunning(running);
}

export function disconnectActiveBatchPort(): void {
  disconnectBatchPortBase(() => {
    syncBatchStopButton(false);
  });
}

export function markPendingBatchLinesCancelled(
  items: BatchLineEl[],
  processedBatchIndexes: Set<number>,
): void {
  items.forEach((li, idx) => {
    if (processedBatchIndexes.has(idx)) {
      return;
    }
    setBatchLineStatus(li, () => t('batchCancelled'), 'is-cancelled');
  });
}

let lastProgress: [completed: number, total: number] = [0, 0];

/** After a language change: the batch list on screen is written again. */
export function repaintBatchLines(): void {
  const lines = Array.from(dom.batchLinesEl?.children ?? []) as BatchLineEl[];
  if (!lines.length) {
    return;
  }
  for (const li of lines) {
    if (li._label && li._statusEl) {
      setBatchLineStatus(li, li._label, li._statusEl.className.replace('batch-line-status', '').trim());
    }
  }
  setBatchProgress(...lastProgress);
  repaintBatchView();
}

export function setBatchProgress(completed: number, total: number): void {
  lastProgress = [completed, total];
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
    dom.batchProgressLabel.textContent = [
      `${completed} / ${total}`,
      popupState.batchDuplicates ? t('batchDuplicatesSkipped', { n: popupState.batchDuplicates }) : '',
    ].filter(Boolean).join(' · ');
  }
}

export function clearBatchScanUi(): void {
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
  resetBatchView();
}

export function isBatchScanUiActive(): boolean {
  return !!(dom.btnBatchStop && !dom.btnBatchStop.hidden);
}

export function isSingleScanStopVisible(): boolean {
  return !!(
    dom.btnSingleStop &&
    !dom.btnSingleStop.hidden &&
    !dom.btnSingleStop.disabled
  );
}

/** Shared single-scan UI teardown (loading / Stop / queue). */
export function endSingleScanUi(): void {
  setLoading(false);
  syncSingleStopButton(false);
  stopQueuePoll();
  void updateQueueBadge();
}
