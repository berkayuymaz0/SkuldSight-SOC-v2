// Toplu tarama listesinin görünümü: satırlar, hükme göre süzgeçler, not satırı.

import { markNote } from '@/ui/popup/note-marks';
import { resolveErrorMessage, t } from '@/i18n';
import { isIncompleteVerdict } from '@/shared/scan/coverage';
import { clearElement } from '@/ui/popup/helpers';
import { threatLabelFromLevel } from '@/ui/popup/result';
import type { BatchLineEl, ScanResultPayload } from '@/ui/popup/state';

import { setBatchLineStatus } from './batch-csv';

const LEVELS = [
  ['malicious', 'batchCountMalicious'],
  ['suspicious', 'batchCountSuspicious'],
  ['clean', 'batchCountClean'],
  ['unknown', 'batchCountUnknown'],
  ['error', 'batchCountError'],
] as const;

/** The value itself is refused, so asking again gives the same answer. */
const FINAL_ERRORS = new Set(['errorInvalidIoc', 'errorPrivateIp', 'errorEmptyIoc']);

let shownLevel = '';
let note: (() => string) | null = null;

const listEl = () => document.getElementById('batch-lines');
const lineEls = () => Array.from(listEl()?.children ?? []) as BatchLineEl[];

export function createBatchLine(text: string, index: number): BatchLineEl {
  const li = document.createElement('li') as BatchLineEl;
  li.className = 'batch-line';
  li.dataset.index = String(index);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'batch-line-btn';
  btn.disabled = true;
  const lineText = document.createElement('span');
  lineText.className = 'batch-line-text';
  lineText.textContent = text;
  const status = document.createElement('span');
  const noteSlot = document.createElement('span');
  noteSlot.className = 'batch-line-note';
  btn.append(lineText, noteSlot, status);
  markNote(noteSlot, text);
  li.append(btn);
  li._buttonEl = btn;
  li._lineTextEl = lineText;
  li._statusEl = status;
  setBatchLineStatus(li, () => t('batchPending'), 'is-pending');
  return li;
}

/** The reason is text of its own below the row: it wraps, and no hover is needed to read it. */
function setReason(li: BatchLineEl, reason: (() => string) | undefined): void {
  li.querySelector('.batch-line-reason')?.remove();
  li._reason = reason;
  if (reason) {
    const el = document.createElement('p');
    el.className = 'batch-line-reason';
    el.textContent = reason();
    li.append(el);
  }
}

function openWith(li: BatchLineEl, onOpen: (from: HTMLElement) => void, title: string): void {
  const btn = li._buttonEl!;
  btn.disabled = false;
  btn.title = title;
  btn.addEventListener('click', () => onOpen(btn));
}

export function paintBatchError(li: BatchLineEl, reason: () => string, errorKey?: string): void {
  li.dataset.level = 'error';
  if (!FINAL_ERRORS.has(errorKey ?? '')) li.dataset.retry = '1';
  setBatchLineStatus(li, () => t('batchError'), 'is-error');
  setReason(li, reason);
}

export function paintBatchVerdict(
  li: BatchLineEl,
  level: string,
  onOpen: (from: HTMLElement) => void,
  opts: { incomplete?: boolean; title: string },
): void {
  const known = LEVELS.some(([id]) => id === level) ? level : 'unknown';
  li.dataset.level = known;
  if (opts.incomplete) li.dataset.retry = '1';
  setBatchLineStatus(
    li,
    () => (opts.incomplete ? t('threatIncomplete') : threatLabelFromLevel(known)),
    known === 'unknown' ? 'is-neutral' : `is-${known}`,
  );
  openWith(li, onOpen, opts.title);
}

/** One finished line of a running batch. */
export function paintBatchResult(
  li: BatchLineEl,
  msg: ScanResultPayload & { status?: string; line?: string },
  onOpen: (from: HTMLElement) => void,
): void {
  if (msg.status === 'empty') {
    li.dataset.level = 'error';
    setBatchLineStatus(li, () => t('batchEmpty'), 'is-empty');
    return;
  }
  if (msg.line && li._lineTextEl) {
    li._lineTextEl.textContent = msg.line;
  }
  if (!msg.ok) {
    paintBatchError(li, () => resolveErrorMessage(msg), msg.errorKey);
    return;
  }
  const level = msg.threatLevel || 'unknown';
  paintBatchVerdict(li, level, onOpen, {
    incomplete: level === 'unknown' && isIncompleteVerdict(msg),
    title: t('batchLineOpen'),
  });
}

function applyFilter(): void {
  for (const li of lineEls()) {
    li.hidden = shownLevel !== '' && li.dataset.level !== shownLevel;
  }
}

/** Counts per verdict; each count is a filter for the list. */
export function paintBatchFilters(): void {
  const host = document.getElementById('batch-filters');
  const lines = lineEls();
  if (host) {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.batchLevel;
    const counts = LEVELS.map(([id, key]) => ({
      id,
      key,
      n: lines.filter((li) => li.dataset.level === id).length,
    })).filter(({ n }) => n > 0);
    if (!counts.some(({ id }) => id === shownLevel)) shownLevel = '';
    clearElement(host);
    host.hidden = counts.length < 2;
    for (const { id, label } of [
      { id: '', label: t('batchFilterAll', { n: lines.length }) },
      ...counts.map(({ id, key, n }) => ({ id: id as string, label: t(key, { n }) })),
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `batch-filter${id ? ` is-${id}` : ''}`;
      btn.dataset.batchLevel = id;
      btn.textContent = label;
      btn.setAttribute('aria-pressed', String(shownLevel === id));
      btn.addEventListener('click', () => {
        shownLevel = id;
        paintBatchFilters();
      });
      host.append(btn);
      if (focused === id) btn.focus();
    }
  }
  applyFilter();
}

/** Lines worth asking again: failed ones, and those without a VirusTotal answer. */
export function failedBatchLines(): string[] {
  return lineEls()
    .filter((li) => li.dataset.retry === '1')
    .map((li) => li._lineTextEl?.textContent ?? '')
    .filter(Boolean);
}

export function syncBatchRetryButton(running: boolean): void {
  const btn = document.getElementById('btn-batch-retry');
  if (!btn) return;
  const n = running ? 0 : failedBatchLines().length;
  btn.hidden = n === 0;
  btn.textContent = t('batchRetryFailed', { n });
}

/** The line under the progress bar; a function, so a language change can write it again. */
export function setBatchNote(source: (() => string) | null): void {
  note = source;
  const el = document.getElementById('batch-note');
  if (!el) return;
  const text = source?.() ?? '';
  if (el.textContent !== text) el.textContent = text;
  el.hidden = !text;
}

export function resetBatchView(): void {
  shownLevel = '';
  setBatchNote(null);
  paintBatchFilters();
  syncBatchRetryButton(true);
}

/** After a language change. */
export function repaintBatchView(): void {
  for (const li of lineEls()) {
    if (li._reason) setReason(li, li._reason);
  }
  paintBatchFilters();
  setBatchNote(note);
  const retry = document.getElementById('btn-batch-retry');
  if (retry && !retry.hidden) syncBatchRetryButton(false);
}
