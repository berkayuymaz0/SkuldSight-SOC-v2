// VT tehdit paneli — grafik, özel karar ve dashboard orchestration.

import { t } from '@/i18n';

import { vtThreatFromStats } from '@/shared/threat-level';

import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import { appendFragment, clearElement } from '@/ui/popup/ui-helpers';

import {
  abuseTierClass,
  isIpScanPayload,
  renderAbuseBlock,
  setProviderPill,
  syncAbuseCardVisibility,
  updateAbuseInlineSummary,
} from './render-abuse';
import {
  isUsomApplicablePayload,
  renderUsomBlock,
  syncUsomCardVisibility,
  updateUsomInlineSummary,
} from './render-usom';
import { engineTotals, threatLabelFromLevel } from './render-context-shared';
export { threatLabelFromLevel } from './render-context-shared';
export {
  canVtReanalyze,
  clearVtReanalyzeStatus,
  showVtReanalyzeStatus,
  syncVtReanalyzeButton,
} from './render-vt-reanalyze';
export { renderEngineThreatBlock, renderHeroFromPayload } from './render-hero-engine';
import { syncVtReanalyzeButton } from './render-vt-reanalyze';

let heimdallEnabled = false;

export function setHeimdallEnabled(enabled: boolean): void {
  heimdallEnabled = enabled;
}

export function getHeimdallEnabled(): boolean {
  return heimdallEnabled;
}

function updateHybridVerdict(payload: ScanResultPayload): void {
  if (!dom.resultVerdict) {
    return;
  }
  const combined = payload.threatLevel || 'neutral';
  dom.resultVerdict.className = `result-verdict is-${combined}`;
  if (payload.iocKind === 'ip') {
    dom.resultVerdict.textContent = threatLabelFromLevel(combined);
    const abuse = payload.abuseipdb;
    if (payload.vtUnavailable) {
      setProviderPill(dom.resultVtPill, t('vtNotConfiguredShort'), 'neutral');
    } else {
      const vtLevel = payload.threatLevelVt || vtThreatFromStats(payload.stats);
      setProviderPill(dom.resultVtPill, threatLabelFromLevel(vtLevel), vtLevel);
    }
    if (abuse && abuse.ok === true && abuse.score != null && Number.isFinite(Number(abuse.score))) {
      setProviderPill(dom.resultAbusePill, `${abuse.score}/100`, abuseTierClass(Number(abuse.score)));
    } else if (abuse && abuse.error === 'not_configured') {
      setProviderPill(dom.resultAbusePill, t('abuseNotConfiguredShort'), 'neutral');
    } else {
      setProviderPill(dom.resultAbusePill, '', '');
    }
    return;
  }
  dom.resultVerdict.textContent = threatLabelFromLevel(combined);
  setProviderPill(dom.resultVtPill, '', '');
  setProviderPill(dom.resultAbusePill, '', '');
}

function renderAnalysisFreshness(payload: ScanResultPayload): void {
  if (!dom.resultVtFreshness) {
    return;
  }
  const fresh = payload.analysisFreshness;
  if (!fresh || fresh.days == null) {
    dom.resultVtFreshness.hidden = true;
    dom.resultVtFreshness.textContent = '';
    dom.resultVtFreshness.className = 'result-vt-freshness';
    return;
  }
  dom.resultVtFreshness.hidden = false;
  dom.resultVtFreshness.textContent =
    fresh.days === 0 ? t('analysisFreshnessToday') : t('analysisFreshnessDays', { n: fresh.days });
  dom.resultVtFreshness.className = `result-vt-freshness${fresh.stale ? ' is-stale' : ''}`;
  if (fresh.stale) {
    dom.resultVtFreshness.title = t('analysisFreshnessStale');
  } else {
    dom.resultVtFreshness.removeAttribute('title');
  }
}

/** VirusTotal permalink'ini yalnızca https://www.virustotal.com alan adına kısıtlar. */
export function sanitizeVtPermalink(rawUrl: string): string {
  const href = String(rawUrl || '').trim();
  if (!href) {
    return '#';
  }
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'www.virustotal.com') {
      return '#';
    }
    return parsed.href;
  } catch {
    return '#';
  }
}

function hasCustomVerdictData(payload: ScanResultPayload): boolean {
  const cv = payload.customVerdict;
  return !!(cv && (cv.score != null || cv.level || (cv.reasons && cv.reasons.length)));
}

function customLevelClass(level: string): string {
  if (level === 'malicious' || level === 'suspicious' || level === 'clean') {
    return level;
  }
  return 'neutral';
}

function updateVtInlineSummary(payload: ScanResultPayload): void {
  if (!dom.resultVtInlineSummary) {
    return;
  }
  if (payload.vtUnavailable) {
    dom.resultVtInlineSummary.textContent = t('vtNotConfiguredShort');
    return;
  }
  const totals = engineTotals(payload.stats);
  if (totals.sum <= 0) {
    dom.resultVtInlineSummary.textContent = t('resultVtNoStats');
    return;
  }
  const vtLevel = payload.threatLevelVt || vtThreatFromStats(payload.stats);
  dom.resultVtInlineSummary.textContent = `${t('chartRatioLine', { d: totals.detected, sum: totals.sum })} · ${threatLabelFromLevel(vtLevel)}`;
}

function appendCustomScoreMeter(parent: HTMLElement, score: number, level: string): void {
  const rounded = Math.round(score);
  const meter = document.createElement('div');
  meter.className = `heimdall-score-meter is-${customLevelClass(level)}`;
  const row = document.createElement('div');
  row.className = 'heimdall-score-meter-row';
  const track = document.createElement('div');
  track.className = 'heimdall-score-track';
  track.setAttribute('role', 'meter');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', String(rounded));
  track.setAttribute('aria-label', t('customVerdictScore', { score: rounded }));
  const fill = document.createElement('span');
  fill.className = 'heimdall-score-fill';
  fill.style.width = `${Math.max(0, Math.min(100, score))}%`;
  track.appendChild(fill);
  const readout = document.createElement('div');
  readout.className = 'heimdall-score-readout';
  const val = document.createElement('span');
  val.className = 'heimdall-score-value';
  val.textContent = String(rounded);
  const max = document.createElement('span');
  max.className = 'heimdall-score-max';
  max.textContent = '/100';
  readout.appendChild(val);
  readout.appendChild(max);
  row.appendChild(track);
  row.appendChild(readout);
  meter.appendChild(row);
  parent.appendChild(meter);
}

function renderCustomVerdictSection(payload: ScanResultPayload): void {
  if (!heimdallEnabled) {
    if (dom.resultCustomVerdictCard) {
      dom.resultCustomVerdictCard.hidden = true;
    }
    setProviderPill(dom.resultCustomVerdictPill, '', '');
    if (dom.resultCustomVerdictMeta) {
      dom.resultCustomVerdictMeta.hidden = true;
      dom.resultCustomVerdictMeta.textContent = '';
    }
    clearElement(dom.resultCustomVerdictReasons);
    if (dom.resultCustomVerdictBlock) {
      clearElement(dom.resultCustomVerdictBlock);
    }
    if (dom.resultCustomVerdictEmpty) {
      dom.resultCustomVerdictEmpty.hidden = true;
    }
    return;
  }

  const cv = payload.customVerdict;
  const hasData = hasCustomVerdictData(payload);
  if (dom.resultCustomVerdictCard) {
    dom.resultCustomVerdictCard.hidden = false;
  }
  if (!hasData || !dom.resultCustomVerdictBlock) {
    setProviderPill(dom.resultCustomVerdictPill, '', '');
    if (dom.resultCustomVerdictMeta) {
      dom.resultCustomVerdictMeta.hidden = true;
      dom.resultCustomVerdictMeta.textContent = '';
    }
    clearElement(dom.resultCustomVerdictReasons);
    if (dom.resultCustomVerdictEmpty && dom.resultCustomVerdictBlock) {
      dom.resultCustomVerdictEmpty.hidden = false;
      if (!dom.resultCustomVerdictBlock.contains(dom.resultCustomVerdictEmpty)) {
        dom.resultCustomVerdictBlock.appendChild(dom.resultCustomVerdictEmpty);
      }
    }
    return;
  }
  const level = cv!.level || 'clean';
  setProviderPill(dom.resultCustomVerdictPill, threatLabelFromLevel(level), customLevelClass(level));
  clearElement(dom.resultCustomVerdictBlock);
  if (cv!.score != null && Number.isFinite(Number(cv!.score))) {
    appendCustomScoreMeter(dom.resultCustomVerdictBlock, Number(cv!.score), level);
  }
  if (dom.resultCustomVerdictMeta) {
    dom.resultCustomVerdictMeta.hidden = false;
    dom.resultCustomVerdictMeta.textContent =
      cv!.score != null
        ? t('customVerdictScore', { score: Math.round(Number(cv!.score)) })
        : threatLabelFromLevel(level);
    dom.resultCustomVerdictMeta.className = `result-extra-summary is-${customLevelClass(level)}`;
    dom.resultCustomVerdictBlock.appendChild(dom.resultCustomVerdictMeta);
  }
  const reasons = Array.isArray(cv!.reasons) ? cv!.reasons : [];
  if (reasons.length && dom.resultCustomVerdictReasons) {
    clearElement(dom.resultCustomVerdictReasons);
    reasons.forEach((reason) => {
      const li = document.createElement('li');
      li.className = 'result-extra-li';
      li.textContent = String(reason);
      dom.resultCustomVerdictReasons!.appendChild(li);
    });
    dom.resultCustomVerdictBlock.appendChild(dom.resultCustomVerdictReasons);
    if (dom.resultCustomVerdictEmpty) {
      dom.resultCustomVerdictEmpty.hidden = true;
    }
  } else if (dom.resultCustomVerdictEmpty) {
    dom.resultCustomVerdictEmpty.hidden = false;
    dom.resultCustomVerdictBlock.appendChild(dom.resultCustomVerdictEmpty);
  }
}

function renderResultChart(
  stats: Record<string, number | undefined> | undefined,
  payload: ScanResultPayload,
): boolean {
  const totals = engineTotals(stats);
  if (!dom.resultChart || !dom.resultChartBar) {
    return false;
  }
  if (totals.sum <= 0) {
    dom.resultChart.hidden = true;
    clearElement(dom.resultChartBar);
    if (dom.resultChartLegend) {
      dom.resultChartLegend.textContent = '';
    }
    clearElement(dom.resultChartRatio);
    if (dom.resultVtEmpty) {
      dom.resultVtEmpty.hidden = false;
    }
    renderAnalysisFreshness(payload);
    updateVtInlineSummary(payload);
    return false;
  }
  dom.resultChart.hidden = false;
  if (dom.resultVtEmpty) {
    dom.resultVtEmpty.hidden = true;
  }
  if (dom.resultChartRatio) {
    clearElement(dom.resultChartRatio);
    const lead = document.createElement('span');
    lead.className = 'result-chart-stat-lead';
    lead.textContent = t('chartRatioLine', { d: totals.detected, sum: totals.sum });
    dom.resultChartRatio.appendChild(lead);
    [
      { cls: 'is-mal', label: t('statMalShort'), val: totals.mal, seg: 'mal' },
      { cls: 'is-susp', label: t('statSuspShort'), val: totals.susp, seg: 'susp' },
      { cls: 'is-und', label: t('statUndShort'), val: totals.und, seg: 'und' },
      { cls: 'is-other', label: t('statOtherShort'), val: totals.other, seg: 'other' },
    ].forEach((m) => {
      if (m.val <= 0 && m.seg === 'other') {
        return;
      }
      const chip = document.createElement('span');
      chip.className = `result-chart-stat ${m.cls}`;
      const lab = document.createElement('span');
      lab.className = 'result-chart-stat-label';
      lab.textContent = m.label;
      const num = document.createElement('span');
      num.className = 'result-chart-stat-val';
      num.textContent = String(m.val);
      chip.appendChild(lab);
      chip.appendChild(num);
      dom.resultChartRatio!.appendChild(chip);
    });
  }
  const pct = (n: number) => Math.max(0, Math.min(100, (n / totals.sum) * 100));
  const segments = [
    { key: 'mal', count: totals.mal, pct: pct(totals.mal) },
    { key: 'susp', count: totals.susp, pct: pct(totals.susp) },
    { key: 'und', count: totals.und, pct: pct(totals.und) },
    { key: 'other', count: totals.other, pct: pct(totals.other) },
  ].filter((seg) => seg.count > 0);
  clearElement(dom.resultChartBar);
  appendFragment(
    dom.resultChartBar,
    segments.map((seg) => {
      const el = document.createElement('span');
      el.className = `result-chart-seg is-${seg.key}`;
      el.style.flexGrow = String(seg.count);
      el.style.flexBasis = `${seg.pct.toFixed(2)}%`;
      el.title = `${t(`chartSeg_${seg.key}`)}: ${seg.count} (${Math.round(seg.pct)}%)`;
      return el;
    }),
  );
  renderAnalysisFreshness(payload);
  if (dom.resultChartLegend) {
    dom.resultChartLegend.textContent = segments
      .map((seg) => `${t(`chartSeg_${seg.key}`)} ${Math.round(seg.pct)}%`)
      .join(' · ');
  }
  const flaggedPct = Math.round(pct(totals.detected));
  dom.resultChartBar.setAttribute('aria-valuenow', String(flaggedPct));
  dom.resultChartBar.setAttribute(
    'aria-label',
    t('chartBarAria', { d: totals.detected, sum: totals.sum, mal: totals.mal, susp: totals.susp }),
  );
  updateVtInlineSummary(payload);
  return true;
}

/** VT grafiği, AbuseIPDB/USOM kartları ve özel kararı birleştiren ana tehdit panelini günceller. */
export function renderThreatDashboard(payload: ScanResultPayload): void {
  const isIp = isIpScanPayload(payload);
  const isUsom = isUsomApplicablePayload(payload);
  syncAbuseCardVisibility(payload);
  syncUsomCardVisibility(payload);
  syncVtReanalyzeButton(payload);
  renderCustomVerdictSection(payload);
  const hasCustom = heimdallEnabled;
  const hasVt = renderResultChart(payload.stats, payload);
  const hasVtPanel = hasVt || !!payload.vtUnavailable;
  const hasAbuseData = isIp && !!payload.abuseipdb;
  const hasUsomPanel = isUsom;
  if (!dom.resultThreatDashboard) {
    updateHybridVerdict(payload);
    if (isIp) {
      renderAbuseBlock(payload);
    }
    if (isUsom) {
      renderUsomBlock(payload);
    }
    updateAbuseInlineSummary(payload);
    updateUsomInlineSummary(payload);
    return;
  }
  if (dom.resultVtDetails) {
    dom.resultVtDetails.hidden = !hasVtPanel;
  }
  dom.resultThreatDashboard.hidden = !hasCustom && !hasVtPanel && !hasAbuseData && !hasUsomPanel;
  dom.resultThreatDashboard.classList.toggle('is-ip-hybrid', isIp && hasAbuseData);
  dom.resultThreatDashboard.classList.toggle('is-usom-scan', isUsom);
  updateHybridVerdict(payload);
  updateAbuseInlineSummary(payload);
  updateUsomInlineSummary(payload);
  if (isIp) {
    renderAbuseBlock(payload);
  }
  if (isUsom) {
    renderUsomBlock(payload);
  }
}
