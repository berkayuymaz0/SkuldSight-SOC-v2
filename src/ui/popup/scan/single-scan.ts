// Tek IoC giriş doğrulama ve tarama akışı başlatma.

import { t } from '@/i18n';

import { dismissScanResultView } from '@/ui/popup/result';

import { dom, popupState } from '@/ui/popup/state';

import { setScanInputExpanded, showError } from '@/ui/popup/ui-helpers';

import { setFileActionMode, validateBatchLines } from './file-input';

import { runBatchScan, runSingleScan } from './port-client';

export function expandScanInput(): void {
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
  const lines = getLinesFromInput();
  dismissScanResultView();
  popupState.recentOpenRequestId += 1;
  if (lines.length === 0) {
    showError(t('errorEmptyIoc'));
    return;
  }
  const limitCheck = validateBatchLines(lines);
  if (!limitCheck.ok) {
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
