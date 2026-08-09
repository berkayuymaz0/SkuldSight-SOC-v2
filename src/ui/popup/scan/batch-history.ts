// Tek IoC ve toplu tarama geçmiş listeleri.

import { t } from '@/i18n';
import { createDownloadIcon } from '@/shared/ui-icons';
import { vtThreatFromStats } from '@/shared/threat-level';

import { setActiveTab } from '@/ui/popup/feeds';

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
import { resolveAbuseDetail } from '@/shared/scan/peer-slot-read';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';
import type { ScanPresentationView } from '@/shared/scan/presentation';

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
  await loadRecentList();
  await loadBatchHistoryList();
}

// Zaman damgasını kullanıcının yerel tarih-saat biçiminde gösterilecek metne çevirir.

export function formatRecentDate(ts: unknown): string {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) {
    return '';
  }
  return new Date(n).toLocaleString();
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
    threatLevel: String(e.threatLevel || 'clean'),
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
// Son tek IoC taramalarını background'dan alıp geçmiş listesinde tıklanabilir öğeler olarak çizer.

function setRecentStatus(message: string, visible: boolean): void {
  if (!dom.recentEmpty) {
    return;
  }
  dom.recentEmpty.hidden = !visible;
  dom.recentEmpty.textContent = message;
}

function setBatchHistoryStatus(message: string, visible: boolean): void {
  if (!dom.batchHistoryEmpty) {
    return;
  }
  dom.batchHistoryEmpty.hidden = !visible;
  dom.batchHistoryEmpty.textContent = message;
}

export async function loadRecentList(): Promise<void> {
  clearElement(dom.recentList);
  setRecentStatus(t('recentLoading'), true);
  try {
    const res = await sendToBackground<{ entries?: Array<Record<string, unknown>>; ok?: boolean }>(
      'GET_RECENT_HISTORY',
    );
    if (!res?.entries) {
      setRecentStatus(t('recentLoadError'), true);
      return;
    }
    const entries = res.entries.filter((e) => e && e.type !== 'batch-summary');
    clearElement(dom.recentList);
    if (entries.length === 0) {
      setRecentStatus(t('recentEmpty'), true);
      return;
    }
    setRecentStatus(t('recentEmpty'), false);
    appendFragment(
      dom.recentList,
      entries.map((e) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'recent-item';
        const tl = String(e.threatLevel || 'clean');
        let badgeClass = 'l-clean';
        if (tl === 'malicious') badgeClass = 'l-mal';
        else if (tl === 'suspicious') badgeClass = 'l-susp';
        const s = (e.stats as Record<string, number>) || {};
        const tlText = threatLabelFromLevel(tl);
        const threatContext = e.threatContext as { suggestedLabel?: string } | undefined;
        const labelHint = threatContext?.suggestedLabel ? String(threatContext.suggestedLabel).slice(0, 48) : '';
        const ioc = document.createElement('span');
        ioc.className = 'recent-item-ioc';
        ioc.textContent = `${e.ioc || ''}${labelHint ? ` · ${labelHint}` : ''}`;
        const meta = document.createElement('span');
        meta.className = 'recent-item-meta';
        const badge = document.createElement('span');
        badge.className = `recent-badge ${badgeClass}`;
        badge.textContent = tlText;
        const kind = document.createElement('span');
        kind.textContent = String(e.kind || '').toUpperCase();
        const stats = document.createElement('span');
        stats.textContent = `${t('domainBadgeMalShort').charAt(0)}${s.malicious || 0} ${t('domainBadgeSuspShort').charAt(0)}${s.suspicious || 0}`;
        const when = document.createElement('span');
        when.className = 'recent-item-when';
        when.textContent = formatRecentDate(e.ts);
        meta.appendChild(badge);
        meta.appendChild(kind);
        meta.appendChild(stats);
        meta.appendChild(when);
        btn.appendChild(ioc);
        btn.appendChild(meta);
        btn.addEventListener('click', () => openRecentEntry(e));
        return btn;
      }),
    );
  } catch {
    clearElement(dom.recentList);
    setRecentStatus(t('recentLoadError'), true);
  }
}
// Seçilen geçmiş kaydını giriş alanına yükler, gerekirse AbuseIPDB ile zenginleştirip sonucu gösterir.

export async function openRecentEntry(e: Record<string, unknown>): Promise<void> {
  cancelInFlightScans();
  stopQueuePoll();
  popupState.recentOpenRequestId += 1;
  const requestId = popupState.recentOpenRequestId;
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
    if (requestId !== popupState.recentOpenRequestId) {
      return;
    }
    renderResult(payload);
  };

  // Prefer presentation/peerSlots (ADR-010) — flat peer bags are deleted by applyPresentation.
  if (payload.iocKind === 'ip' && !resolveAbuseDetail(payload)) {
    try {
      const vtLevel =
        payload.threatLevelVt ||
        vtThreatFromStats(payload.stats) ||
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
      if (requestId !== popupState.recentOpenRequestId) {
        return;
      }
      applyPeerLookupResponse(payload as Record<string, unknown>, res);
    } catch (err) {
      console.error('[SkuldSight:popup:batchHistory:abuseLookup]', err);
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
    setBatchHistoryStatus(t('emptyFileScans'), true);
    return;
  }
  setBatchHistoryStatus(t('emptyFileScans'), false);
  appendFragment(
    dom.batchHistoryList,
    entries.map((entry) => {
      const li = document.createElement('li');
      li.className = 'batch-history-item';
      const counts = entry.counts || {};
      const name = entry.fileName ? String(entry.fileName) : t('batchSummaryUnknownFile');
      const total = Math.max(0, Number(entry.total) || 0);
      const riskyCount = (Number(counts.malicious) || 0) + (Number(counts.suspicious) || 0);
      const cleanCount = Number(counts.clean) || 0;
      const errorCount = (Number(counts.error) || 0) + (Number(counts.empty) || 0);
      const meta =
        t('batchSummaryMeta', {
          total,
          mal: Number(counts.malicious) || 0,
          susp: Number(counts.suspicious) || 0,
          clean: Number(counts.clean) || 0,
          err: (Number(counts.error) || 0) + (Number(counts.empty) || 0),
        }) + (entry.ts ? ` · ${formatRecentDate(entry.ts)}` : '');
      const top = Array.isArray(entry.topRiskItems) ? entry.topRiskItems.slice(0, 3) : [];
      const titleEl = document.createElement('div');
      titleEl.className = 'batch-history-title';
      titleEl.textContent = name;
      const metaEl = document.createElement('div');
      metaEl.className = 'batch-history-meta';
      metaEl.textContent = meta + (errorCount > 0 ? ` · ${t('batchErrorCount', { n: errorCount })}` : '');
      const countsEl = document.createElement('div');
      countsEl.className = 'batch-history-counts';
      const riskEl = document.createElement('span');
      riskEl.className = 'batch-count-pill batch-count-risk';
      riskEl.textContent = t('batchRiskCount', { n: riskyCount });
      const cleanEl = document.createElement('span');
      cleanEl.className = 'batch-count-pill batch-count-clean';
      cleanEl.textContent = t('batchCleanCount', { n: cleanCount });
      countsEl.appendChild(riskEl);
      countsEl.appendChild(cleanEl);
      const topEl = document.createElement('div');
      topEl.className = 'batch-history-top';
      topEl.textContent = top.length
        ? top.map((it) => `[${it.threatLevel || 'clean'}] ${it.ioc || ''}`).join(' | ')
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
      li.appendChild(countsEl);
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

export async function loadBatchHistoryList(): Promise<void> {
  clearElement(dom.batchHistoryList);
  setBatchHistoryStatus(t('batchHistoryLoading'), true);
  try {
    const res = await sendToBackground<{ entries?: BatchHistoryEntry[] }>('GET_BATCH_HISTORY');
    if (!res?.entries) {
      setBatchHistoryStatus(t('batchHistoryLoadError'), true);
      return;
    }
    renderBatchHistory(res.entries);
  } catch {
    clearElement(dom.batchHistoryList);
    setBatchHistoryStatus(t('batchHistoryLoadError'), true);
  }
}
// Geçmiş bölümünde genel ve toplu tarama sekmeleri arasında geçiş yapar.

export function setActiveRecentTab(next: 'general' | 'batch'): void {
  popupState.activeRecentTab = next === 'batch' ? 'batch' : 'general';
  dom.recentTabGeneral?.classList.toggle('is-active', popupState.activeRecentTab === 'general');
  dom.recentTabGeneral?.setAttribute('aria-pressed', popupState.activeRecentTab === 'general' ? 'true' : 'false');
  dom.recentTabBatch?.classList.toggle('is-active', popupState.activeRecentTab === 'batch');
  dom.recentTabBatch?.setAttribute('aria-pressed', popupState.activeRecentTab === 'batch' ? 'true' : 'false');
  if (dom.recentPanelGeneral) dom.recentPanelGeneral.hidden = popupState.activeRecentTab !== 'general';
  if (dom.recentPanelBatch) dom.recentPanelBatch.hidden = popupState.activeRecentTab !== 'batch';
}
