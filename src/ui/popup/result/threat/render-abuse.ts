// AbuseIPDB tehdit paneli — skor göstergesi, istatistikler ve rapor linki.

import { t } from '@/i18n';

import { abuseScoreToRiskTier } from '@/shared/ioc';

import { dom } from '@/ui/popup/state';

import type { ScanResultPayload } from '@/ui/popup/state';

import { applySafeExternalLink, clearElement } from '@/ui/popup/ui-helpers';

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
  el.className = `result-provider-pill${levelClass ? ` is-${levelClass}` : ''}`;
}

export function abuseTierClass(score: number): string {
  const tier = abuseScoreToRiskTier(score);
  if (tier === 'unknown') return 'neutral';
  if (tier === 'low') return 'clean';
  if (tier === 'medium' || tier === 'high') return 'suspicious';
  if (tier === 'critical') return 'malicious';
  return 'neutral';
}

export function isIpScanPayload(payload: ScanResultPayload | null): boolean {
  return !!(payload && payload.iocKind === 'ip');
}

export function abuseErrorMessage(abuse: Record<string, unknown> | undefined): string {
  if (!abuse || !abuse.error) {
    return '';
  }
  if (abuse.error === 'not_configured') {
    return t('abuseNotConfigured');
  }
  if (abuse.errorKey && typeof abuse.errorKey === 'string' && t(abuse.errorKey) !== abuse.errorKey) {
    return t(abuse.errorKey);
  }
  return String(abuse.error);
}

export function syncAbuseCardVisibility(payload: ScanResultPayload | null): void {
  const show = isIpScanPayload(payload);
  if (dom.resultThreatDashboard) {
    dom.resultThreatDashboard.classList.toggle('is-ip-scan', show);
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

/** AbuseIPDB rapor linkini yalnızca güvenilir /check/ URL'lerine izin vererek doğrular. */
function sanitizeAbuseReportUrl(rawUrl: string): string {
  const href = String(rawUrl || '').trim();
  if (!href) {
    return '';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.abuseipdb.com') {
      return '';
    }
    if (!parsed.pathname.startsWith('/check/')) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

export function updateAbuseInlineSummary(payload: ScanResultPayload): void {
  if (!dom.resultAbuseInlineSummary) {
    return;
  }
  const abuse = payload.abuseipdb;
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
  if (abuse.error) {
    dom.resultAbuseInlineSummary.textContent = abuseErrorMessage(abuse);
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
  if (!isIpScanPayload(payload)) {
    syncAbuseCardVisibility(payload);
    return;
  }
  const abuse = payload.abuseipdb;
  if (!abuse || abuse.ok !== true) {
    if (abuse && abuse.error === 'not_configured') {
      const note = document.createElement('p');
      note.className = 'result-abuse-note';
      note.textContent = t('abuseNotConfigured');
      dom.resultAbuseBlock.appendChild(note);
    } else if (abuse && abuse.error) {
      const err = document.createElement('p');
      err.className = 'result-abuse-note is-error';
      err.textContent = abuseErrorMessage(abuse);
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
  if (abuse.abuseLink) {
    const href = sanitizeAbuseReportUrl(String(abuse.abuseLink));
    if (href) {
      const foot = document.createElement('div');
      foot.className = 'result-abuse-foot';
      const link = document.createElement('a');
      link.className = 'result-abuse-link';
      applySafeExternalLink(link, href);
      link.textContent = t('abuseOpenReport');
      foot.appendChild(link);
      dom.resultAbuseBlock.appendChild(foot);
    }
  }
}
