// Toplu tarama satırının ayrıntısı — eldeki sonuçla kartı açar, liste arkada bekler.

import { updateScanCompactPreview } from '@/ui/popup/helpers/scan-form';
import { setScanInputExpanded, syncScanResultOpenClass } from '@/ui/popup/helpers';
import { renderResult } from '@/ui/popup/result';
import { dom, popupState, type ScanResultPayload } from '@/ui/popup/state';

import { syncBatchDownloadButton } from './file-input';

let openedFrom: HTMLElement | null = null;
let listInput = '';
let listInputExpanded = false;

export function openBatchLineDetail(payload: ScanResultPayload, from: HTMLElement): void {
  openedFrom = from;
  listInput = dom.input?.value ?? '';
  listInputExpanded = !dom.inputSurfaceCard?.classList.contains('is-compact');
  if (dom.batchWrap) dom.batchWrap.hidden = true;
  popupState.batchDetailOpen = true;
  renderResult(payload);
  if (dom.btnBatchBack) dom.btnBatchBack.hidden = false;
  dom.btnBatchBack?.focus();
}

export function closeBatchLineDetail(): void {
  if (!popupState.batchDetailOpen) return;
  popupState.batchDetailOpen = false;
  popupState.lastResultPayload = null;
  if (dom.btnBatchBack) dom.btnBatchBack.hidden = true;
  if (dom.resultCard) dom.resultCard.hidden = true;
  if (dom.batchWrap) dom.batchWrap.hidden = false;
  if (dom.resultWrap) dom.resultWrap.hidden = false;
  if (dom.input) {
    dom.input.value = listInput;
    updateScanCompactPreview();
  }
  setScanInputExpanded(listInputExpanded);
  syncBatchDownloadButton();
  syncScanResultOpenClass();
  openedFrom?.focus();
  openedFrom = null;
}
