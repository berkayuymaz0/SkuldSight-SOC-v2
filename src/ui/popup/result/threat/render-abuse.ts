// AbuseIPDB tehdit paneli — skor göstergesi, istatistikler ve rapor linki.

import { t } from '@/i18n';

import { abuseScoreToRiskTier } from '@/shared/ioc';

import { dom } from '@/ui/popup/state';

import type { ScanResultPayload } from '@/ui/popup/state';

import { clearElement } from '@/ui/popup/helpers';
import { shouldShowPeerCard } from '@/shared/scan/presentation';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { peerHasRenderableData, resolveAbuseDetail } from '@/shared/scan/peer-slot-read';
import { normalizeUiThreatLevel } from './render-context-shared';

export function setProviderPill(el: HTMLElement | null, text: string, levelClass: string): void {
  if (!el) {
    return;
  }
  if (!text) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = text;
  const sev = normalizeUiThreatLevel(levelClass);
  el.className = `result-provider-pill is-${sev}`;
}

export function isIpScanPayload(payload: ScanResultPayload | null): boolean {
  return !!(payload && payload.iocKind === 'ip');
}

/** Kart gösterilsin mi — disabled/skipped veya veri yok → gizle (USOM sözleşmesi ile aynı). */
export function shouldShowAbuseCard(payload: ScanResultPayload | null): boolean {
  if (!isIpScanPayload(payload) || !payload) {
    return false;
  }
  return shouldShowPeerCard({
    status: peerSlotStatus(payload, 'abuse'),
    hasData: peerHasRenderableData(payload, 'abuse'),
    isPendingPeer: isPeerPending(payload, 'abuse'),
  });
}

export function abuseErrorMessage(abuse: Record<string, unknown> | undefined): string {
  if (!abuse) {
    return '';
  }
  if (abuse.error === 'not_configured') {
    return t('abuseNotConfigured');
  }
  if (abuse.errorKey && typeof abuse.errorKey === 'string' && t(abuse.errorKey) !== abuse.errorKey) {
    const vars =
      abuse.errorVars && typeof abuse.errorVars === 'object'
        ? (abuse.errorVars as Record<string, string | number>)
        : undefined;
    return t(abuse.errorKey, vars);
  }
  if (abuse.error) {
    return String(abuse.error);
  }
  return '';
}

export function syncAbuseCardVisibility(payload: ScanResultPayload | null): void {
  const isIp = isIpScanPayload(payload);
  const show = shouldShowAbuseCard(payload);
  if (dom.resultThreatDashboard) {
    dom.resultThreatDashboard.classList.toggle('is-ip-scan', isIp);
    if (payload?.iocKind) {
      dom.resultThreatDashboard.setAttribute('data-ioc-kind', payload.iocKind);
    } else {
      dom.resultThreatDashboard.removeAttribute('data-ioc-kind');
    }
  }
  if (dom.resultAbuseCard) {
    dom.resultAbuseCard.hidden = !show;
    if (show) {
      dom.resultAbuseCard.removeAttribute('aria-hidden');
    } else {
      dom.resultAbuseCard.setAttribute('aria-hidden', 'true');
    }
  }
  if (!show) {
    clearElement(dom.resultAbuseBlock);
    setProviderPill(dom.resultAbusePill, '', '');
  }
}

export function updateAbuseInlineSummary(payload: ScanResultPayload): void {
  if (!dom.resultAbuseInlineSummary) {
    return;
  }
  if (!shouldShowAbuseCard(payload)) {
    dom.resultAbuseInlineSummary.textContent = '';
    return;
  }
  // Prefer checking UI while peer is pending — never treat missing detail as perpetual loading.
  if (isPeerPending(payload, 'abuse')) {
    dom.resultAbuseInlineSummary.textContent = t('abuseChecking');
    return;
  }
  const abuse = resolveAbuseDetail(payload);
  if (!abuse) {
    dom.resultAbuseInlineSummary.textContent = '';
    return;
  }
  if (abuse.ok === true && abuse.score != null && Number.isFinite(Number(abuse.score))) {
    dom.resultAbuseInlineSummary.textContent = `${Math.round(Number(abuse.score))}/100`;
    return;
  }
  if (abuse.error === 'not_configured') {
    dom.resultAbuseInlineSummary.textContent = t('abuseNotConfiguredShort');
    return;
  }
  const errMsg = abuseErrorMessage(abuse) || (abuse.ok !== true ? t('abuseLookupFailed') : '');
  if (errMsg) {
    dom.resultAbuseInlineSummary.textContent = errMsg;
    return;
  }
  dom.resultAbuseInlineSummary.textContent = '';
}

/** AbuseIPDB rapor sayısı, pencere ve son bildirim istatistiklerini grid olarak çizer. */
function appendAbuseStatGrid(parent: HTMLElement, abuse: Record<string, unknown>): void {
  const grid = document.createElement('div');
  grid.className = 'abuse-stat-grid';
  const items: Array<{ label: string; value: string; sub: string }> = [];
  if (abuse.totalReports != null) {
    items.push({
      label: t('abuseStatTotalReports'),
      value: String(abuse.totalReports),
      sub: t('abuseStatOverallDays', { days: Number(abuse.overallDays) || 365 }),
    });
  }
  if (abuse.includeReports && abuse.windowReportTotal != null) {
    items.push({
      label: t('abuseStatWindowReports'),
      value: String(abuse.windowReportTotal),
      sub: t('abuseStatWindowDays', { days: Number(abuse.windowDays) || 90 }),
    });
  }
  if (abuse.fetchedReports != null && abuse.includeReports) {
    items.push({
      label: t('abuseStatFetched'),
      value: String(abuse.fetchedReports),
      sub: t('abuseStatPageNote'),
    });
  }
  if (abuse.lastReportedAt) {
    items.push({
      label: t('abuseStatLastReported'),
      value: String(abuse.lastReportedAt).slice(0, 16).replace('T', ' '),
      sub: '',
    });
  }
  items.forEach((item) => {
    const cell = document.createElement('div');
    cell.className = 'abuse-stat-cell';
    const lab = document.createElement('span');
    lab.className = 'abuse-stat-label';
    lab.textContent = item.label;
    const val = document.createElement('strong');
    val.className = 'abuse-stat-value';
    val.textContent = item.value;
    cell.appendChild(lab);
    cell.appendChild(val);
    if (item.sub) {
      const sub = document.createElement('span');
      sub.className = 'abuse-stat-sub';
      sub.textContent = item.sub;
      cell.appendChild(sub);
    }
    grid.appendChild(cell);
  });
  if (items.length) {
    parent.appendChild(grid);
  }
}
/** AbuseIPDB en sık rapor kategorilerini yatay çubuk grafik olarak gösterir. */
function appendAbuseCategoryBars(parent: HTMLElement, categories: unknown): void {
  const cats = Array.isArray(categories) ? categories.slice(0, 5) : [];
  if (!cats.length) {
    return;
  }
  const max = Math.max(...cats.map((c) => Number((c as { count?: number }).count) || 0));
  const wrap = document.createElement('div');
  wrap.className = 'abuse-category-bars';
  const heading = document.createElement('p');
  heading.className = 'abuse-category-bars-title';
  heading.textContent = t('abuseTopCategories');
  wrap.appendChild(heading);
  cats.forEach((raw) => {
    const item = raw as { categoryId?: number; categoryName?: string; count?: number };
    const row = document.createElement('div');
    row.className = 'abuse-category-row';
    const label = document.createElement('span');
    label.className = 'abuse-category-row-label';
    label.textContent = `#${item.categoryId} ${item.categoryName}`;
    label.title = String(item.categoryName || '');
    const track = document.createElement('div');
    track.className = 'abuse-category-row-track';
    const fill = document.createElement('span');
    fill.className = 'abuse-category-row-fill';
    const count = Number(item.count) || 0;
    fill.style.width = `${max > 0 ? Math.max(8, (count / max) * 100) : 0}%`;
    const num = document.createElement('span');
    num.className = 'abuse-category-row-count';
    num.textContent = String(count);
    track.appendChild(fill);
    row.appendChild(label);
    row.appendChild(track);
    row.appendChild(num);
    wrap.appendChild(row);
  });
  parent.appendChild(wrap);
}
/** IP taramalarında AbuseIPDB skor göstergesi, istatistikler ve rapor linkini doldurur. */
export function renderAbuseBlock(payload: ScanResultPayload): void {
  if (!dom.resultAbuseBlock) {
    return;
  }
  clearElement(dom.resultAbuseBlock);
  if (!shouldShowAbuseCard(payload)) {
    syncAbuseCardVisibility(payload);
    return;
  }
  if (isPeerPending(payload, 'abuse')) {
    const loading = document.createElement('div');
    loading.className = 'result-abuse-loading';
    const spinner = document.createElement('span');
    spinner.className = 'result-abuse-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'result-abuse-loading-label';
    label.textContent = t('abuseChecking');
    loading.appendChild(spinner);
    loading.appendChild(label);
    dom.resultAbuseBlock.appendChild(loading);
    return;
  }

  const abuse = resolveAbuseDetail(payload);
  if (!abuse) {
    return;
  }
  if (abuse.ok !== true) {
    if (abuse.error === 'not_configured') {
      const note = document.createElement('p');
      note.className = 'result-abuse-note';
      note.textContent = t('abuseNotConfigured');
      dom.resultAbuseBlock.appendChild(note);
    } else {
      const msg = abuseErrorMessage(abuse) || t('abuseLookupFailed');
      const err = document.createElement('p');
      err.className = 'result-abuse-note is-error';
      err.textContent = msg;
      dom.resultAbuseBlock.appendChild(err);
    }
    return;
  }
  if (abuse.score != null && Number.isFinite(Number(abuse.score))) {
    const tier = abuseScoreToRiskTier(Number(abuse.score));
    const meter = document.createElement('div');
    meter.className = `abuse-score-meter is-tier-${tier}`;
    const track = document.createElement('div');
    track.className = 'abuse-score-track';
    track.setAttribute('role', 'meter');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(Math.round(Number(abuse.score))));
    track.setAttribute('aria-label', t('abuseScoreLine', { score: Number(abuse.score) }));
    const fill = document.createElement('span');
    fill.className = 'abuse-score-fill';
    fill.style.width = `${Math.max(0, Math.min(100, Number(abuse.score)))}%`;
    track.appendChild(fill);
    const readout = document.createElement('div');
    readout.className = 'abuse-score-readout';
    const val = document.createElement('span');
    val.className = 'abuse-score-value';
    val.textContent = String(Math.round(Number(abuse.score)));
    const max = document.createElement('span');
    max.className = 'abuse-score-max';
    max.textContent = '/100';
    readout.appendChild(val);
    readout.appendChild(max);
    const cap = document.createElement('p');
    cap.className = 'abuse-score-caption';
    cap.textContent = t('abuseConfidenceCaption');
    const meterRow = document.createElement('div');
    meterRow.className = 'abuse-score-meter-row';
    meterRow.appendChild(track);
    meterRow.appendChild(readout);
    meter.appendChild(meterRow);
    meter.appendChild(cap);
    dom.resultAbuseBlock.appendChild(meter);
  }
  appendAbuseStatGrid(dom.resultAbuseBlock, abuse);
  if (abuse.includeReports) {
    appendAbuseCategoryBars(dom.resultAbuseBlock, abuse.categoryBreakdown);
  } else {
    const hint = document.createElement('p');
    hint.className = 'result-abuse-check-only';
    hint.textContent = t('abuseCheckOnlyHint');
    dom.resultAbuseBlock.appendChild(hint);
  }
  // Dış rapor linki yalnızca action bar’da (peer-footer).
}
