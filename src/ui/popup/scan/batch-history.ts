// Tek IoC ve toplu tarama geçmiş listeleri.

import { t } from '@/i18n';
import { createDownloadIcon } from '@/shared/ui-icons';

import { markNote } from '@/ui/popup/note-marks';
import { setActiveTab } from '@/ui/popup/feeds';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { showScannedIoc } from '@/ui/popup/helpers/scan-form';

import { dismissScanResultView, leaveBatchLineDetail, renderResult, stopQueuePoll, threatLabelFromLevel } from '@/ui/popup/result';

import {
  dom,
  popupState,
  type BatchExportRow,
  type BatchHistoryEntry,
  type BatchSummaryRow,
  type ScanResultPayload,
} from '@/ui/popup/state';

import {
  appendFragment,
  clearElement,
  collapseScanInput,
  hideError,
  isScanBusy,
  sendToBackground,
  showCopyToast,
  syncScanResultOpenClass,
} from '@/ui/popup/helpers';

import { gunzipFromBase64 } from '@/shared/csv-pack';

import { buildBatchHistorySummary, parseBatchCsv } from '@/shared/scan/batch-export';

import { downloadCsvBlob } from './batch-csv';

import {
  createBatchLine,
  paintBatchError,
  paintBatchVerdict,
  resetBatchView,
  setBatchNote,
  syncBatchRetryButton,
} from './batch-view';

import { syncBatchDownloadButton } from './file-input';

import { setBatchProgress } from './scan-ui-binder';

import { cancelInFlightScans } from './scan-lifecycle';

import { getCatalogEntry } from '@/shared/integrations/catalog';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';
import type { ScanPresentationView } from '@/shared/scan/presentation';

import { recentPeerIds, recentSeverityLevel } from './recent-row';
import { ageSince, formatRecentDate, setRelativeTime } from './recent-time';

export { formatRecentDate, formatRecentRelative, refreshRelativeTimes } from './recent-time';

export async function saveBatchSummary(rows: BatchSummaryRow[], exportRows: BatchExportRow[]): Promise<void> {
  if (!rows.length) {
    return;
  }
  const summary = buildBatchHistorySummary(rows, exportRows, {
    id: popupState.batchRunId,
    fileName: popupState.lastImportedFileName,
    planned: popupState.lastBatchSourceLines.length,
  });
  await sendToBackground('SAVE_BATCH_HISTORY', { summary });
  await loadRecentList({ force: true });
  await loadBatchHistoryList({ force: true });
}

// Geçmiş kaydındaki alanları tekrar gösterilebilir tarama sonucu nesnesine dönüştürür.

export function payloadFromRecentEntry(e: Record<string, unknown>): ScanResultPayload | null {
  if (!e) {
    return null;
  }
  const payload: ScanResultPayload = {
    ok: true,
    ioc: String(e.ioc || ''),
    iocKind: String(e.kind || ''),
    stats: e.stats as ScanResultPayload['stats'],
    threatLevel: String(e.threatLevel || 'unknown'),
    reputation: e.reputation as ScanResultPayload['reputation'],
    permalink: String(e.permalink || ''),
    details: Array.isArray(e.details) ? (e.details as ScanResultPayload['details']) : [],
    hero: e.hero as ScanResultPayload['hero'],
    threatContext: e.threatContext as ScanResultPayload['threatContext'],
    extendedThreatLabels: !!e.extendedThreatLabels,
    engineBreakdown: e.engineBreakdown as ScanResultPayload['engineBreakdown'],
    relationshipPreview: e.relationshipPreview as ScanResultPayload['relationshipPreview'],
    relationshipPreviewSecondary: e.relationshipPreviewSecondary as ScanResultPayload['relationshipPreviewSecondary'],
    mitreTechniques: e.mitreTechniques as ScanResultPayload['mitreTechniques'],
    customVerdict: e.customVerdict as ScanResultPayload['customVerdict'],
    ...(Number(e.ts) > 0 ? { savedAt: Number(e.ts) } : {}),
  };
  if (payload.iocKind === 'ip') {
    if (e.abuseipdb) payload.abuseipdb = e.abuseipdb as Record<string, unknown>;
    if (e.threatLevelVt) payload.threatLevelVt = String(e.threatLevelVt);
    if (e.threatLevelAbuse) payload.threatLevelAbuse = String(e.threatLevelAbuse);
  }
  if (e.usom) {
    payload.usom = e.usom as ScanResultPayload['usom'];
  }
  if (e.threatLevelUsom) {
    payload.threatLevelUsom = String(e.threatLevelUsom);
  }
  if (Array.isArray(e.sandboxVerdicts)) {
    payload.sandboxVerdicts = e.sandboxVerdicts as ScanResultPayload['sandboxVerdicts'];
  }
  if (e.analysisFreshness && typeof e.analysisFreshness === 'object') {
    payload.analysisFreshness = ageSince(
      e.analysisFreshness as ScanResultPayload['analysisFreshness'],
      e.ts,
    );
  }
  if (e.vtObjectId) {
    payload.vtObjectId = String(e.vtObjectId);
  }
  if (e.vtUnavailable) {
    payload.vtUnavailable = true;
  }
  const presentation = e.presentation as ScanPresentationView | undefined;
  if (presentation?.cards?.length) {
    // History reopen only (ADR-021): Recent entries still store VT-rich fields on the
    // flat bag + stubbed presentation. Hydrate rebuilds peerSlots and drops stale flat
    // peer bags so dual-read matches the live streaming path. Do not remove until
    // history v2 is presentation-only.
    applyPresentationToFlatPayload(
      payload as unknown as Record<string, unknown>,
      presentation,
    );
    return payload;
  }
  // Legacy recent entries without presentation — invent peerSlots from flat (compat).
  const peerSlots: NonNullable<ScanResultPayload['peerSlots']> = {};
  if (payload.abuseipdb) {
    peerSlots.abuse = slotFromFlatPeer(payload.abuseipdb as Record<string, unknown>);
  }
  if (payload.usom) {
    peerSlots.usom = slotFromFlatPeer(payload.usom as Record<string, unknown>);
  }
  if (Object.keys(peerSlots).length > 0) {
    payload.peerSlots = peerSlots;
  }
  return payload;
}

function slotFromFlatPeer(bag: Record<string, unknown>): NonNullable<ScanResultPayload['peerSlots']>[string] {
  const ok = bag.ok === true;
  return {
    status: ok ? 'ok' : 'error',
    ...(!ok && typeof bag.error === 'string' ? { error: bag.error } : {}),
    ...(!ok && typeof bag.errorKey === 'string' ? { errorKey: bag.errorKey } : {}),
    ...(!ok && bag.errorVars && typeof bag.errorVars === 'object'
      ? { errorVars: bag.errorVars as Record<string, string | number> }
      : {}),
  };
}

type RecentStatusKind = 'empty' | 'loading' | 'error' | 'hidden';

function setListStatus(
  emptyEl: HTMLElement | null,
  hintEl: HTMLElement | null,
  kind: RecentStatusKind,
  message: string,
): void {
  if (!emptyEl) {
    return;
  }
  if (kind === 'hidden') {
    emptyEl.hidden = true;
    emptyEl.classList.remove('is-loading', 'is-error');
    emptyEl.removeAttribute('role');
    if (hintEl) hintEl.hidden = true;
    return;
  }
  emptyEl.hidden = false;
  emptyEl.textContent = message;
  emptyEl.classList.toggle('is-loading', kind === 'loading');
  emptyEl.classList.toggle('is-error', kind === 'error');
  if (kind === 'loading' || kind === 'error') {
    emptyEl.setAttribute('role', 'status');
  } else {
    emptyEl.removeAttribute('role');
  }
  if (hintEl) {
    hintEl.hidden = kind !== 'empty';
  }
}

function setRecentStatus(kind: RecentStatusKind, message: string): void {
  setListStatus(dom.recentEmpty, dom.recentEmptyHint, kind, message);
  if (dom.recentShowAll) {
    dom.recentShowAll.hidden = true;
  }
}

function setBatchHistoryStatus(kind: RecentStatusKind, message: string): void {
  setListStatus(dom.batchHistoryEmpty, dom.batchEmptyHint, kind, message);
}

function buildGeneralRecentItem(e: Record<string, unknown>): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'recent-item-wrap';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'recent-item';

  const iocText = String(e.ioc || '');
  const level = recentSeverityLevel(e.threatLevel);
  const levelLabel = threatLabelFromLevel(level);
  btn.setAttribute('aria-label', t('recentOpenSavedAria', { ioc: iocText || '—', level: levelLabel }));
  btn.title = recentRowDetails(e, iocText);

  const ioc = document.createElement('span');
  ioc.className = 'recent-item-ioc';
  ioc.textContent = iocText;

  const verdict = document.createElement('span');
  verdict.className = 'recent-item-verdict';
  const sev = document.createElement('span');
  sev.className = `recent-sev is-${level}`;
  sev.textContent = levelLabel;
  verdict.appendChild(sev);
  // Stays visible: a verdict reached without VirusTotal is weaker.
  if (e.vtUnavailable === true) {
    const stub = document.createElement('span');
    stub.className = 'recent-item-stub';
    stub.textContent = t('recentVtUnavailable');
    verdict.appendChild(stub);
  }

  markNote(verdict, iocText);

  const when = document.createElement('span');
  when.className = 'recent-item-when';
  setRelativeTime(when, e.ts);

  btn.append(ioc, verdict, when);
  btn.addEventListener('click', () => openRecentEntry(e));
  li.appendChild(btn);
  return li;
}

/** Tooltip: full indicator, then kind, threat label, sources and exact time. */
function recentRowDetails(e: Record<string, unknown>, iocText: string): string {
  const threatContext = e.threatContext as { suggestedLabel?: string } | undefined;
  const sources = recentPeerIds(e).map((id) => t(getCatalogEntry(id)?.displayNameKey ?? id));
  const details = [
    String(e.kind || '').toUpperCase(),
    String(threatContext?.suggestedLabel || '').slice(0, 48),
    sources.join(', '),
    formatRecentDate(e.ts),
  ].filter(Boolean);
  return [iocText, details.join(' · ')].filter(Boolean).join('\n');
}

/** Rows shown before "Show all"; keeps the list from filling a tall side panel. */
export const RECENT_COLLAPSED_ROWS = 5;
let recentExpanded = false;

function applyRecentCollapse(): void {
  const rows = Array.from(dom.recentList?.children ?? []) as HTMLElement[];
  rows.forEach((row, index) => {
    row.hidden = !recentExpanded && index >= RECENT_COLLAPSED_ROWS;
  });
  const button = dom.recentShowAll;
  if (button) {
    button.hidden = rows.length <= RECENT_COLLAPSED_ROWS;
    button.textContent = recentExpanded ? t('recentShowLess') : t('recentShowAll', { n: rows.length });
    button.setAttribute('aria-expanded', String(recentExpanded));
  }
}

export function toggleRecentExpanded(): void {
  recentExpanded = !recentExpanded;
  applyRecentCollapse();
  if (!recentExpanded) {
    dom.recentShowAll?.scrollIntoView({ block: 'nearest' });
  }
}

let recentLoadId = 0;
let batchHistoryLoadId = 0;
/** Skip full history rebuilds when visibility/storage storms within this window. */
export const HISTORY_COALESCE_MS = 10_000;
let lastRecentListOkAt = 0;
let lastBatchHistoryOkAt = 0;

/** Test helper: clear coalesce timestamps so loads are not skipped. */
export function resetHistoryLoadCoalesceForTests(): void {
  lastRecentListOkAt = 0;
  lastBatchHistoryOkAt = 0;
  recentExpanded = false;
}

export type HistoryLoadOptions = { force?: boolean };

export async function loadRecentList(opts: HistoryLoadOptions = {}): Promise<void> {
  if (
    !opts.force &&
    lastRecentListOkAt > 0 &&
    Date.now() - lastRecentListOkAt < HISTORY_COALESCE_MS
  ) {
    return;
  }
  const requestId = ++recentLoadId;
  clearElement(dom.recentList);
  setRecentStatus('loading', t('recentLoading'));
  try {
    const res = await sendToBackground<{ entries?: Array<Record<string, unknown>>; ok?: boolean }>(
      'GET_RECENT_HISTORY',
    );
    if (requestId !== recentLoadId) return;
    if (!res?.entries) {
      setRecentStatus('error', t('recentLoadError'));
      return;
    }
    const entries = res.entries.filter((e) => e && e.type !== 'batch-summary');
    clearElement(dom.recentList);
    if (entries.length === 0) {
      setRecentStatus('empty', t('recentEmpty'));
      lastRecentListOkAt = Date.now();
      return;
    }
    setRecentStatus('hidden', '');
    appendFragment(
      dom.recentList,
      entries.map((e) => buildGeneralRecentItem(e)),
    );
    applyRecentCollapse();
    lastRecentListOkAt = Date.now();
  } catch (err) {
    logPopupError('popup:recentLoad', err);
    if (requestId !== recentLoadId) return;
    clearElement(dom.recentList);
    setRecentStatus('error', t('recentLoadError'));
  }
}

/** Shows a history row exactly as it was saved; nothing is sent to a provider. */
export function openRecentEntry(e: Record<string, unknown>): void {
  if (isScanBusy()) {
    // Opening a saved row must not throw away a running list.
    showCopyToast(t('scanBusyNotice'));
    return;
  }
  cancelInFlightScans();
  stopQueuePoll();
  const payload = payloadFromRecentEntry(e);
  if (!payload) {
    return;
  }
  if (popupState.activeTab !== 'scan') {
    setActiveTab('scan', false);
  }
  popupState.inputHasDraft = false;
  showScannedIoc(String(e.ioc || ''));
  hideError();
  leaveBatchLineDetail();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  renderResult(payload);
}

/** Sıfır olmayan sayılar, adlarıyla: "18 zararlı · 7 şüpheli". */
function batchCountParts(counts: Record<string, number>): string[] {
  const n = (key: string): number => Number(counts[key]) || 0;
  return (
    [
      ['batchCountMalicious', n('malicious')],
      ['batchCountSuspicious', n('suspicious')],
      ['batchCountClean', n('clean')],
      ['batchCountUnknown', n('unknown')],
      ['batchCountError', n('error') + n('empty')],
    ] as const
  )
    .filter(([, count]) => count > 0)
    .map(([key, count]) => t(key, { n: count }));
}

// Kayıtlı toplu tarama özetlerini geçmiş panelinde liste halinde render eder.

export function renderBatchHistory(entries: BatchHistoryEntry[]): void {
  if (!dom.batchHistoryList || !dom.batchHistoryEmpty) {
    return;
  }
  clearElement(dom.batchHistoryList);
  if (!entries.length) {
    setBatchHistoryStatus('empty', t('emptyFileScans'));
    return;
  }
  setBatchHistoryStatus('hidden', '');
  appendFragment(
    dom.batchHistoryList,
    entries.map((entry) => {
      const li = document.createElement('li');
      li.className = 'batch-history-item is-download-only';
      const counts = entry.counts || {};
      const name = entry.fileName ? String(entry.fileName) : t('batchSummaryUnknownFile');
      const total = Math.max(0, Number(entry.total) || 0);
      const meta =
        [
          Number(entry.planned) > total
            ? t('batchSummaryPartial', { done: total, total: Number(entry.planned) })
            : t('batchSummaryTotal', { total }),
          ...batchCountParts(counts),
        ].join(' · ');
      const top = Array.isArray(entry.topRiskItems) ? entry.topRiskItems.slice(0, 2) : [];
      const titleEl = document.createElement('button');
      titleEl.type = 'button';
      titleEl.title = t('batchOpenSaved');
      titleEl.addEventListener('click', () => void openBatchHistory(entry));
      titleEl.className = 'batch-history-title';
      titleEl.textContent = name;
      const metaEl = document.createElement('div');
      metaEl.className = 'batch-history-meta';
      metaEl.textContent = meta;
      if (entry.ts) {
        const when = document.createElement('span');
        setRelativeTime(when, entry.ts);
        metaEl.append(' · ', when);
      }
      const abs = formatRecentDate(entry.ts);
      if (abs) {
        metaEl.title = abs;
      }
      const topEl = document.createElement('div');
      topEl.className = 'batch-history-top';
      topEl.textContent = top.length
        ? top
            .map((it) => `${threatLabelFromLevel(it.threatLevel || 'unknown')} ${it.ioc || ''}`.trim())
            .join(' · ')
        : t('batchSummaryNoRiskItems');
      const actionsEl = document.createElement('div');
      actionsEl.className = 'batch-history-actions';
      const btnDownload = document.createElement('button');
      btnDownload.type = 'button';
      btnDownload.className = 'batch-mini-action batch-mini-download';
      btnDownload.title = t('batchActionDownloadTable');
      btnDownload.setAttribute('aria-label', t('batchActionDownloadTable'));
      btnDownload.appendChild(createDownloadIcon());
      btnDownload.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void downloadBatchHistoryCsv(entry);
      });
      actionsEl.appendChild(btnDownload);
      li.appendChild(titleEl);
      li.appendChild(metaEl);
      li.appendChild(topEl);
      li.appendChild(actionsEl);
      return li;
    }),
  );
}

// Geçmişte saklanan toplu tarama CSV içeriğini dosya olarak indirir.

async function savedCsv(entry: BatchHistoryEntry): Promise<string> {
  if (!entry.csvGz) {
    return entry.csv ? String(entry.csv) : '';
  }
  try {
    return await gunzipFromBase64(String(entry.csvGz));
  } catch (err) {
    logPopupError('popup:batchHistoryCsv', err);
    return '';
  }
}

/** Shows a saved run as a list again. Only the table was kept, so a row is scanned anew when opened. */
export async function openBatchHistory(entry: BatchHistoryEntry): Promise<void> {
  if (isScanBusy()) {
    showCopyToast(t('scanBusyNotice'));
    return;
  }
  const csv = await savedCsv(entry);
  const rows = csv ? parseBatchCsv(csv) : null;
  if (!rows?.length || !dom.batchLinesEl || !dom.batchWrap || !dom.resultWrap) {
    showCopyToast(t(csv ? 'batchOpenFailed' : 'batchActionNoTable'));
    return;
  }
  dismissScanResultView();
  clearElement(dom.batchLinesEl);
  appendFragment(
    dom.batchLinesEl,
    rows.map((row, idx) => {
      const value = row.input_scanned || row.input_raw;
      const li = createBatchLine(value, idx);
      if (row.status === 'ok') {
        paintBatchVerdict(li, row.threat, () => scanSavedRow?.(value), { title: t('batchLineRescan') });
      } else {
        paintBatchError(li, () => row.error || t('batchEmpty'), row.status === 'empty' ? 'errorEmptyIoc' : undefined);
      }
      return li;
    }),
  );
  popupState.batchDuplicates = 0;
  popupState.lastBatchExportRows = rows;
  popupState.lastBatchSummaryRows = rows.map(({ status, threat, ioc, type }) => ({ status, threat, ioc, type }));
  if (dom.resultCard) dom.resultCard.hidden = true;
  dom.resultWrap.hidden = false;
  dom.batchWrap.hidden = false;
  resetBatchView();
  setBatchProgress(rows.length, Math.max(rows.length, Number(entry.planned) || 0));
  setBatchNote(() => t('batchSavedNote', { time: formatRecentDate(entry.ts) }));
  syncBatchRetryButton(false);
  syncBatchDownloadButton();
  syncScanResultOpenClass();
  collapseScanInput();
  dom.batchWrap.scrollIntoView({ block: 'start' });
}

let scanSavedRow: ((value: string) => void) | null = null;

/** Set by the scan module; importing it here would be a cycle. */
export function setSavedRowScanHandler(handler: (value: string) => void): void {
  scanSavedRow = handler;
}

export async function downloadBatchHistoryCsv(entry: BatchHistoryEntry): Promise<void> {
  const csv = await savedCsv(entry);
  if (!csv) {
    showCopyToast(t('batchActionNoTable'));
    return;
  }
  if (entry.csvTruncated) {
    showCopyToast(t('batchCsvTruncated'));
  }
  const filename =
    (entry.csvFileName ? String(entry.csvFileName) : '') ||
    `vt-batch-history-${new Date(entry.ts || Date.now()).toISOString().replace(/[:.]/g, '-')}.csv`;
  downloadCsvBlob(`\ufeff${csv}`, filename);
}

// Toplu tarama geçmişini background'dan çekip geçmiş paneline yansıtır.

export async function loadBatchHistoryList(opts: HistoryLoadOptions = {}): Promise<void> {
  if (
    !opts.force &&
    lastBatchHistoryOkAt > 0 &&
    Date.now() - lastBatchHistoryOkAt < HISTORY_COALESCE_MS
  ) {
    return;
  }
  const requestId = ++batchHistoryLoadId;
  clearElement(dom.batchHistoryList);
  setBatchHistoryStatus('loading', t('batchHistoryLoading'));
  try {
    const res = await sendToBackground<{ entries?: BatchHistoryEntry[] }>('GET_BATCH_HISTORY');
    if (requestId !== batchHistoryLoadId) return;
    if (!res?.entries) {
      setBatchHistoryStatus('error', t('batchHistoryLoadError'));
      return;
    }
    renderBatchHistory(res.entries);
    lastBatchHistoryOkAt = Date.now();
  } catch (err) {
    logPopupError('popup:batchHistoryLoad', err);
    if (requestId !== batchHistoryLoadId) return;
    clearElement(dom.batchHistoryList);
    setBatchHistoryStatus('error', t('batchHistoryLoadError'));
  }
}

// Geçmiş bölümünde genel ve toplu tarama sekmeleri arasında geçiş yapar.

export function setActiveRecentTab(next: 'general' | 'batch'): void {
  popupState.activeRecentTab = next === 'batch' ? 'batch' : 'general';
  const isGeneral = popupState.activeRecentTab === 'general';
  dom.recentTabGeneral?.classList.toggle('is-active', isGeneral);
  dom.recentTabGeneral?.setAttribute('aria-selected', isGeneral ? 'true' : 'false');
  dom.recentTabGeneral?.setAttribute('tabindex', isGeneral ? '0' : '-1');
  dom.recentTabBatch?.classList.toggle('is-active', !isGeneral);
  dom.recentTabBatch?.setAttribute('aria-selected', !isGeneral ? 'true' : 'false');
  dom.recentTabBatch?.setAttribute('tabindex', !isGeneral ? '0' : '-1');
  if (dom.recentPanelGeneral) dom.recentPanelGeneral.hidden = !isGeneral;
  if (dom.recentPanelBatch) dom.recentPanelBatch.hidden = isGeneral;
}
