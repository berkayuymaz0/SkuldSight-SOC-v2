// Tek IoC ve toplu tarama geçmiş listeleri.

import { t } from '@/i18n';
import { createDownloadIcon } from '@/shared/ui-icons';
import { vtThreatFromStats } from '@/shared/threat-level';

import { setActiveTab } from '@/ui/popup/feeds';
import { logPopupError } from '@/ui/popup/helpers/safe-log';

import { renderResult, stopQueuePoll, threatLabelFromLevel } from '@/ui/popup/result';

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
  hideError,
  sendToBackground,
  showCopyToast,
} from '@/ui/popup/helpers';

import { buildBatchCsv, downloadCsvBlob, summarizeBatchRows } from './batch-csv';

import { cancelInFlightScans } from './scan-lifecycle';

import { applyPeerLookupResponse } from '@/ui/popup/helpers/peer-lookup';
import type { RunIntegrationLookupResponse } from '@/messaging/protocol';
import { resolveAbuseDetail, resolveVtUiField } from '@/shared/scan/peer-slot-read';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';
import type { ScanPresentationView } from '@/shared/scan/presentation';

import { recentPeerPresence, recentSeverityLevel } from './recent-row';
import { formatRecentDate, formatRecentRelative } from './recent-time';

export { formatRecentDate, formatRecentRelative } from './recent-time';

export async function saveBatchSummary(rows: BatchSummaryRow[], exportRows: BatchExportRow[]): Promise<void> {
  if (!rows.length) {
    return;
  }
  const summary = summarizeBatchRows(rows) as Record<string, unknown>;
  if (exportRows.length > 0) {
    summary.csv = buildBatchCsv(exportRows);
    summary.csvFileName = `vt-batch-${new Date(summary.ts as number).toISOString().replace(/[:.]/g, '-')}.csv`;
  }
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
    payload.analysisFreshness = e.analysisFreshness as ScanResultPayload['analysisFreshness'];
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
  btn.title = t('recentOpenSavedTitle');

  const ioc = document.createElement('span');
  ioc.className = 'recent-item-ioc';
  ioc.textContent = iocText;
  if (iocText) {
    ioc.title = iocText;
  }

  const threatContext = e.threatContext as { suggestedLabel?: string } | undefined;
  const labelHint = threatContext?.suggestedLabel
    ? String(threatContext.suggestedLabel).slice(0, 48)
    : '';
  if (labelHint) {
    const labelChip = document.createElement('span');
    labelChip.className = 'recent-item-label';
    labelChip.textContent = labelHint;
    labelChip.title = labelHint;
    btn.appendChild(ioc);
    btn.appendChild(labelChip);
  } else {
    btn.appendChild(ioc);
  }

  const meta = document.createElement('span');
  meta.className = 'recent-item-meta';

  const sev = document.createElement('span');
  sev.className = `recent-sev is-${level}`;
  sev.textContent = levelLabel;

  const kind = document.createElement('span');
  kind.className = 'recent-item-kind';
  kind.textContent = String(e.kind || '').toUpperCase();

  const when = document.createElement('span');
  when.className = 'recent-item-when';
  when.textContent = formatRecentRelative(e.ts);
  const abs = formatRecentDate(e.ts);
  if (abs) {
    when.title = abs;
  }

  meta.appendChild(sev);
  meta.appendChild(kind);
  meta.appendChild(when);

  if (e.vtUnavailable === true) {
    const stub = document.createElement('span');
    stub.className = 'recent-item-stub';
    stub.textContent = t('recentVtUnavailable');
    meta.appendChild(stub);
  }

  const peers = recentPeerPresence(e);
  if (peers.vt || peers.abuse || peers.usom) {
    const strip = document.createElement('span');
    strip.className = 'recent-peer-strip';
    strip.setAttribute('aria-hidden', 'true');
    (['vt', 'abuse', 'usom'] as const).forEach((id) => {
      if (!peers[id]) return;
      const dot = document.createElement('span');
      dot.className = `recent-peer-dot is-${id}`;
      dot.dataset.peer = id;
      strip.appendChild(dot);
    });
    meta.appendChild(strip);
  }

  btn.appendChild(meta);
  btn.addEventListener('click', () => openRecentEntry(e));
  li.appendChild(btn);
  return li;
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
    lastRecentListOkAt = Date.now();
  } catch (err) {
    logPopupError('popup:recentLoad', err);
    if (requestId !== recentLoadId) return;
    clearElement(dom.recentList);
    setRecentStatus('error', t('recentLoadError'));
  }
}

// Seçilen geçmiş kaydını giriş alanına yükler, gerekirse AbuseIPDB ile zenginleştirip sonucu gösterir.

export async function openRecentEntry(e: Record<string, unknown>): Promise<void> {
  cancelInFlightScans();
  stopQueuePoll();
  popupState.recentOpenRequestId += 1;
  const requestId = popupState.recentOpenRequestId;
  const sessionId = popupState.scanSessionId;
  const payload = payloadFromRecentEntry(e);
  if (!payload) {
    return;
  }
  if (popupState.activeTab !== 'scan') {
    setActiveTab('scan', false);
  }
  if (dom.input) {
    dom.input.value = String(e.ioc || '');
  }
  hideError();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }

  const finish = () => {
    if (requestId !== popupState.recentOpenRequestId || sessionId !== popupState.scanSessionId) {
      return;
    }
    renderResult(payload);
  };

  // Prefer presentation/peerSlots (ADR-010) — flat peer bags are deleted by applyPresentation.
  if (payload.iocKind === 'ip' && !resolveAbuseDetail(payload)) {
    try {
      const vtLevel =
        payload.threatLevelVt ||
        vtThreatFromStats(resolveVtUiField<ScanResultPayload['stats']>(payload, 'stats')) ||
        payload.threatLevel ||
        'clean';
      if (!payload.threatLevelVt) {
        payload.threatLevelVt = vtLevel;
      }
      const res = await sendToBackground<RunIntegrationLookupResponse>('RUN_INTEGRATION_LOOKUP', {
        integrationId: 'abuse',
        ioc: payload.ioc,
        iocKind: 'ip',
      });
      if (requestId !== popupState.recentOpenRequestId || sessionId !== popupState.scanSessionId) {
        return;
      }
      applyPeerLookupResponse(payload as Record<string, unknown>, res);
    } catch (err) {
      // Abuse enrich is optional — keep history row without peer detail.
      logPopupError('popup:batchHistory:abuseLookup', err);
    }
    finish();
    return;
  }
  finish();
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
        t('batchSummaryMeta', {
          total,
          mal: Number(counts.malicious) || 0,
          susp: Number(counts.suspicious) || 0,
          clean: Number(counts.clean) || 0,
          err: (Number(counts.error) || 0) + (Number(counts.empty) || 0),
        }) + (Number(counts.unknown) > 0 ? ` · ${threatLabelFromLevel('unknown')}: ${counts.unknown}` : '') +
        (entry.ts ? ` · ${formatRecentRelative(entry.ts)}` : '');
      const top = Array.isArray(entry.topRiskItems) ? entry.topRiskItems.slice(0, 2) : [];
      const titleEl = document.createElement('div');
      titleEl.className = 'batch-history-title';
      titleEl.textContent = name;
      const metaEl = document.createElement('div');
      metaEl.className = 'batch-history-meta';
      metaEl.textContent = meta;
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
        downloadBatchHistoryCsv(entry);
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

export function downloadBatchHistoryCsv(entry: BatchHistoryEntry): void {
  const csv = entry.csv ? String(entry.csv) : '';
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
