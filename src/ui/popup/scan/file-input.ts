// Dosya yükleme düğmesi ve IoC listesi dosya girişi (CSV indirme yalnız batch-wrap).

import { t } from '@/i18n';

import { MAX_BATCH_LINE_LEN, MAX_BATCH_LINES } from '@/messaging';

import { saveScanDraft } from '@/shared/scan/input-draft';
import { parseScanInput } from '@/shared/scan/input-lines';
import { createFileUploadIcon } from '@/shared/ui-icons';

import { dom, popupState } from '@/ui/popup/state';

import {
  clearElement,
  hideError,
  setFileImportStatus,
  showError,
  updateScanQuotaHint,
} from '@/ui/popup/helpers';

import { logPopupError } from '@/ui/popup/helpers/safe-log';

import { syncBatchSiem } from './batch-siem';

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
// Ayrılmış satırdan (tırnak kurallarıyla) ilk sütunu okur.

function firstColumnFromDelimited(line: string, delimiters: ReadonlySet<string>): string {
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
    if (!inQuotes && delimiters.has(ch!)) {
      break;
    }
    cell += ch;
  }
  return unquoteCsvCell(cell.trim());
}
const CSV_DELIMITERS: ReadonlySet<string> = new Set([',', ';', '\t']);
// Tabs never occur in an IoC: Excel "Text (Tab delimited)" .txt exports still work.
const TEXT_DELIMITERS: ReadonlySet<string> = new Set(['\t']);

/**
 * Dosya içeriğinden yorum ve başlık satırlarını atlayarak taranacak IoC listesini çıkarır.
 * `.csv`: first column (`,` `;` tab, quotes honoured). Anything else: the whole line is the
 * IoC (only a tab splits) — URLs with `,` or `;` (query, `;jsessionid=`) stay intact.
 */
export function parseFileToIocLines(text: string, fileName = ''): string[] {
  const delimiters = /\.csv$/i.test(fileName.trim()) ? CSV_DELIMITERS : TEXT_DELIMITERS;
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
    const cell = firstColumnFromDelimited(trimmed, delimiters);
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

/** File bytes → text: UTF-16 (BOM; Windows "Unicode text" exports) or UTF-8. */
export function decodeIocFileBytes(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function forgetImportedFile(): void {
  popupState.lastImportedFileName = '';
  popupState.lastImportedLinesKey = '';
}

/** Input kartı file btn her zaman load — download yalnız #btn-batch-download. */
export function setFileActionMode(_mode?: 'load' | 'download'): void {
  if (!dom.btnFileAction) {
    syncBatchDownloadButton();
    return;
  }
  dom.btnFileAction.setAttribute('data-mode', 'load');
  syncFileActionButtonLabel();
  syncBatchDownloadButton();
}

export function syncFileActionButtonLabel(): void {
  if (!dom.btnFileAction) {
    return;
  }
  clearElement(dom.btnFileAction);
  dom.btnFileAction.classList.add('is-icon-only');
  dom.btnFileAction.setAttribute('data-mode', 'load');
  dom.btnFileAction.appendChild(createFileUploadIcon());
  dom.btnFileAction.title = t('loadFromFileTitle');
  dom.btnFileAction.setAttribute('aria-label', t('loadFromFile'));
}

/** Batch wrap görünür ve CSV hazırsa indirme düğmesini göster. */
export function syncBatchDownloadButton(): void {
  if (!dom.btnBatchDownload) {
    return;
  }
  const shouldShow =
    !!dom.batchWrap &&
    dom.batchWrap.hidden === false &&
    popupState.lastBatchExportRows.length > 0;
  dom.btnBatchDownload.hidden = !shouldShow;
  void syncBatchSiem(shouldShow).catch((err) => logPopupError('popup:batchSiem', err));
}

export function wireScanFileInput(): void {
  if (!dom.btnFileAction || !dom.fileIocList) {
    return;
  }
  dom.btnFileAction.addEventListener('click', () => {
    dom.fileIocList!.click();
  });
  dom.fileIocList.addEventListener('change', () => {
    const f = dom.fileIocList!.files?.[0];
    if (!f) {
      return;
    }
    if (f.size > MAX_BATCH_FILE_BYTES) {
      dom.fileIocList!.value = '';
      showError(() => t('errorBatchFileTooLarge'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      const text = result instanceof ArrayBuffer ? decodeIocFileBytes(result) : String(result || '');
      const { lines, duplicates } = parseScanInput(parseFileToIocLines(text, f.name || '').join('\n'));
      dom.fileIocList!.value = '';
      if (lines.length === 0) {
        forgetImportedFile();
        showError(() => t('fileImportEmpty'));
        return;
      }
      const limitCheck = validateBatchLines(lines);
      if (!limitCheck.ok) {
        forgetImportedFile();
        showError(() => t(limitCheck.errorKey, limitCheck.errorVars));
        return;
      }
      popupState.lastImportedFileName = f.name || '';
      popupState.lastImportedLinesKey = lines.join('\n');
      if (dom.input) {
        dom.input.value = lines.join('\n');
        popupState.inputHasDraft = true;
      }
      setFileActionMode('load');
      hideError();
      setFileImportStatus(() =>
        [
          t('fileImportLoaded', { n: lines.length }),
          duplicates ? t('batchDuplicatesSkipped', { n: duplicates }) : '',
        ].filter(Boolean).join(' · '),
      );
      void saveScanDraft(lines.join('\n')).catch((err) => logPopupError('popup:draftSave', err));
      void updateScanQuotaHint();
    };
    reader.onerror = () => {
      dom.fileIocList!.value = '';
      forgetImportedFile();
      showError(() => t('fileReadError'));
    };
    reader.readAsArrayBuffer(f);
  });
}
