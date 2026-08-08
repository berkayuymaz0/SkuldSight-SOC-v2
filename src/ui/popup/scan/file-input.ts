// Dosya yükleme/indirme düğmesi ve IoC listesi dosya girişi.

import { t } from '@/i18n';

import { MAX_BATCH_LINE_LEN, MAX_BATCH_LINES } from '@/messaging';

import { createDownloadIcon, createFileUploadIcon } from '@/shared/ui-icons';

import { dom, popupState } from '@/ui/popup/state';

import {
  clearElement,
  hideError,
  setFileImportStatus,
  showError,
  updateScanQuotaHint,
} from '@/ui/popup/helpers';

import { downloadBatchCsv } from './batch-csv';

const MAX_BATCH_FILE_BYTES = 1024 * 1024;

export function validateBatchLines(lines: string[]) {
  if (lines.length > MAX_BATCH_LINES) {
    return { ok: false as const, errorKey: 'errorBatchTooManyLines', errorVars: { max: MAX_BATCH_LINES } };
  }
  for (const line of lines) {
    if (String(line || '').length > MAX_BATCH_LINE_LEN) {
      return { ok: false as const, errorKey: 'errorBatchLineTooLong', errorVars: { max: MAX_BATCH_LINE_LEN } };
    }
  }
  return { ok: true as const };
}
// CSV hücresindeki çift tırnak kaçışlarını kaldırarak ham değeri döndürür.

function unquoteCsvCell(s: string): string {
  s = String(s || '').trim();
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
    return s.slice(1, -1).replace(/""/g, '"');
  }
  return s;
}
// Virgül, noktalı virgül veya sekme ile ayrılmış satırdan ilk sütunu okur.

function firstColumnFromDelimited(line: string): string {
  const value = String(line || '').trim();
  if (!value) {
    return '';
  }
  let inQuotes = false;
  let cell = '';
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '"') {
      if (inQuotes && value[i + 1] === '"') {
        cell += '""';
        i += 1;
        continue;
      }
      inQuotes = !inQuotes;
      cell += ch;
      continue;
    }
    if (!inQuotes && (ch === '\t' || ch === ';' || ch === ',')) {
      break;
    }
    cell += ch;
  }
  return unquoteCsvCell(cell.trim());
}
// Dosya içeriğinden yorum ve başlık satırlarını atlayarak taranacak IoC listesini çıkarır.

function parseFileToIocLines(text: string): string[] {
  let content = String(text || '');
  if (content.charCodeAt(0) === 0xfeff) {
    content = content.slice(1);
  }
  const raw = content.split(/\r?\n/);
  const out: string[] = [];
  for (const line of raw) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.indexOf('#') === 0) {
      continue;
    }
    const cell = firstColumnFromDelimited(trimmed);
    if (cell) {
      out.push(cell);
    }
  }
  if (out.length > 0) {
    const h = out[0]!.toLowerCase();
    if (/^(ioc|indicator|value|hash|ip|domain|url|type|source)(,|;|\t|$)/i.test(h) || h === 'ioc') {
      out.shift();
    }
  }
  return out;
}

export function fileActionMode(): 'load' | 'download' {
  if (!dom.btnFileAction) {
    return 'load';
  }
  return dom.btnFileAction.getAttribute('data-mode') === 'download' ? 'download' : 'load';
}
// Dosya düğmesini yükleme veya indirme moduna geçirir ve etiketlerini günceller.

export function setFileActionMode(mode: 'load' | 'download'): void {
  if (!dom.btnFileAction) {
    return;
  }
  dom.btnFileAction.setAttribute('data-mode', mode === 'download' ? 'download' : 'load');
  syncFileActionButtonLabel();
  syncBatchDownloadButton();
}
// Dosya düğmesinin simgesini veya metnini aktif moda göre günceller.

export function syncFileActionButtonLabel(): void {
  if (!dom.btnFileAction) {
    return;
  }
  const isDownload = fileActionMode() === 'download';
  clearElement(dom.btnFileAction);
  if (isDownload) {
    dom.btnFileAction.classList.remove('is-icon-only');
    dom.btnFileAction.appendChild(createDownloadIcon());
    const label = document.createElement('span');
    label.className = 'btn-file-action-label';
    label.textContent = t('fileActionDownloadShort');
    dom.btnFileAction.appendChild(label);
    dom.btnFileAction.title = t('downloadResultsCsv');
    dom.btnFileAction.setAttribute('aria-label', t('downloadResultsCsv'));
    return;
  }
  dom.btnFileAction.classList.add('is-icon-only');
  dom.btnFileAction.appendChild(createFileUploadIcon());
  dom.btnFileAction.title = t('loadFromFileTitle');
  dom.btnFileAction.setAttribute('aria-label', t('loadFromFile'));
}
// Toplu tarama sonuçları hazırsa ayrı indirme düğmesinin görünürlüğünü ayarlar.

export function syncBatchDownloadButton(): void {
  if (!dom.btnBatchDownload) {
    return;
  }
  const shouldShow =
    fileActionMode() === 'download' &&
    !!dom.batchWrap &&
    dom.batchWrap.hidden === false &&
    popupState.lastBatchExportRows.length > 0;
  dom.btnBatchDownload.hidden = !shouldShow;
}

export function wireScanFileInput(): void {
  if (!dom.btnFileAction || !dom.fileIocList) {
    return;
  }
  dom.btnFileAction.addEventListener('click', () => {
    if (fileActionMode() === 'download') {
      downloadBatchCsv();
      return;
    }
    dom.fileIocList!.click();
  });
  dom.fileIocList.addEventListener('change', () => {
    const f = dom.fileIocList!.files?.[0];
    if (!f) {
      return;
    }
    if (f.size > MAX_BATCH_FILE_BYTES) {
      dom.fileIocList!.value = '';
      showError(t('errorBatchFileTooLarge'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const lines = parseFileToIocLines(String(reader.result || ''));
      popupState.lastImportedFileName = f.name || '';
      dom.fileIocList!.value = '';
      if (lines.length === 0) {
        showError(t('fileImportEmpty'));
        return;
      }
      const limitCheck = validateBatchLines(lines);
      if (!limitCheck.ok) {
        showError(t(limitCheck.errorKey, limitCheck.errorVars));
        return;
      }
      if (dom.input) {
        dom.input.value = lines.join('\n');
      }
      setFileActionMode('load');
      hideError();
      setFileImportStatus(t('fileImportLoaded', { n: lines.length }));
      void updateScanQuotaHint();
    };
    reader.onerror = () => {
      dom.fileIocList!.value = '';
      showError(t('fileReadError'));
    };
    reader.readAsText(f, 'UTF-8');
  });
}
