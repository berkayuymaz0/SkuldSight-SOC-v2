// Toplu tarama CSV dışa aktarma satırları ve indirme.

import { t } from '@/i18n';
import {
  batchExportRowFromMessage,
  batchSummaryRowFromMessage,
  buildBatchCsv,
} from '@/shared/scan/batch-export';
import { popupState, type BatchLineEl, type ScanResultPayload } from '@/ui/popup/state';

import { syncBatchDownloadButton, syncFileActionButtonLabel } from './file-input';

export function resetBatchExport(): void {
  popupState.lastBatchExportRows = [];
  popupState.lastBatchSummaryRows = [];
  popupState.lastBatchSourceLines = [];
  syncFileActionButtonLabel();
  syncBatchDownloadButton();
}
// Yeni bir toplu tarama için kaynak satırları saklar ve dışa aktarma listelerini sıfırlar.

export function initBatchExport(lines: string[]): void {
  // A list typed or edited after a file import must not be labelled with that file's name.
  if (lines.join('\n') !== popupState.lastImportedLinesKey) {
    popupState.lastImportedFileName = '';
    popupState.lastImportedLinesKey = '';
  }
  popupState.lastBatchSourceLines = lines.slice();
  popupState.batchRunId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  popupState.lastBatchExportRows = [];
  popupState.lastBatchSummaryRows = [];
  syncFileActionButtonLabel();
  syncBatchDownloadButton();
}
export function appendBatchExportRow(msg: ScanResultPayload, lines: string[], idx: number): void {
  popupState.lastBatchExportRows.push(
    batchExportRowFromMessage(msg, lines[idx] ?? '', idx, {
      fileName: popupState.lastImportedFileName,
      useAbuse: popupState.batchUseAbuse,
    }),
  );
}
// Verilen CSV metnini belirtilen dosya adıyla tarayıcı indirmesi olarak başlatır.

export function downloadCsvBlob(csvText: string, filename: string): void {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
// Son tamamlanan toplu tarama sonuçlarını UTF-8 BOM'lu CSV dosyası olarak indirir.

export function downloadBatchCsv(): void {
  if (!popupState.lastBatchExportRows.length) {
    return;
  }
  downloadCsvBlob(
    `\ufeff${buildBatchCsv(popupState.lastBatchExportRows)}`,
    `vt-batch-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`,
  );
}

/** Bir satırın durumunu yazar; metin, dil değişince yeniden üretilebilsin diye işlev olarak gelir. */
export function setBatchLineStatus(li: BatchLineEl, label: () => string, cls: string): void {
  const statusEl = li._statusEl || li.querySelector('.batch-line-status');
  if (!statusEl) {
    return;
  }
  const text = label();
  li._label = label;
  statusEl.textContent = text;
  li.title = cls === 'is-error' ? text : '';
  if (li._buttonEl && !li._buttonEl.disabled) {
    li._buttonEl.title = t('batchLineOpen');
  }
  statusEl.className = `batch-line-status ${cls}`;
}
// Gelen satır mesajını özet listesine ekler.

export function appendBatchSummaryRowFromMessage(msg: ScanResultPayload): void {
  if (msg?.type === 'BATCH_LINE') {
    popupState.lastBatchSummaryRows.push(batchSummaryRowFromMessage(msg));
  }
}
