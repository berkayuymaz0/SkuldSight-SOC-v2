// VT tehdit paneli — grafik, özel karar ve dashboard orchestration.

import { t } from '@/i18n';

import { vtThreatFromStats } from '@/shared/threat-level';
import {
  getPeerSlot,
  resolveAbuseDetail,
  resolveVtStats,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';

import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import { appendFragment, clearElement } from '@/ui/popup/helpers';

import { renderPeerThreatCards, ensurePeerCardRenderersRegistered } from './cards';
import {
  setProviderPill,
  shouldShowAbuseCard,
  updateAbuseInlineSummary,
} from './render-abuse';
import {
  shouldShowUsomCard,
  updateUsomInlineSummary,
} from './render-usom';
import {
  engineTotals,
  normalizeUiThreatLevel,
  threatLabelFromLevel,
} from './render-context-shared';
import {
  applyDominantPeerOpenPolicy,
  getMountedPeerIds,
  mountPeerSlots,
} from './peer-shell';
import {
  renderL0Freshness,
  renderProvenanceRail,
  renderTrustHint,
} from './provenance-rail';
export { threatLabelFromLevel } from './render-context-shared';
export {
  canVtReanalyze,
  clearVtReanalyzeStatus,
  showVtReanalyzeStatus,
  syncVtReanalyzeButton,
} from './render-vt-reanalyze';
export { renderEngineThreatBlock, renderHeroFromPayload } from './render-hero-engine';
import { syncVtReanalyzeButton } from './render-vt-reanalyze';

function updateHybridVerdict(payload: ScanResultPayload): void {
  if (!dom.resultVerdict) {
    return;
  }
  const combined = normalizeUiThreatLevel(payload.threatLevel);
  dom.resultVerdict.className = `result-verdict is-${combined}`;
  if (payload.iocKind === 'ip') {
    dom.resultVerdict.textContent = threatLabelFromLevel(combined);
    const abuse = resolveAbuseDetail(payload);
    const vtStatus = peerSlotStatus(payload, 'vt');
    const vtPending =
      vtStatus === 'pending' ||
      isPeerPending(payload, 'vt') ||
      (Array.isArray(payload.pendingPeers) && payload.pendingPeers.includes('vt'));
    if (payload.vtUnavailable || vtStatus === 'error' || vtStatus === 'disabled') {
      setProviderPill(
        dom.resultVtPill,
        payload.vtUnavailable ? t('vtNotConfiguredShort') : t('resultVtNoStats'),
        'neutral',
      );
    } else if (vtPending) {
      setProviderPill(dom.resultVtPill, '…', 'neutral');
    } else if (resolveVtUiField(payload, 'vtNotFound') === true) {
      setProviderPill(dom.resultVtPill, t('resultVtNotFoundShort'), 'neutral');
    } else {
      const vtLevel = normalizeUiThreatLevel(
        resolveVtUiField<string>(payload, 'threatLevelVt') ||
          payload.threatLevelVt ||
          vtThreatFromStats(resolveVtStats(payload)),
      );
      setProviderPill(dom.resultVtPill, threatLabelFromLevel(vtLevel), vtLevel);
    }
    if (abuse && abuse.ok === true && abuse.score != null && Number.isFinite(Number(abuse.score))) {
      // Kapalı özet inline’da; pill tekrarı yok.
      setProviderPill(dom.resultAbusePill, '', '');
    } else if (abuse && abuse.error === 'not_configured') {
      setProviderPill(dom.resultAbusePill, t('abuseNotConfiguredShort'), 'neutral');
    } else if (abuse && abuse.ok !== true) {
      setProviderPill(dom.resultAbusePill, t('abuseLookupFailed'), 'neutral');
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
  const fresh = resolveVtUiField<ScanResultPayload['analysisFreshness']>(
    payload,
    'analysisFreshness',
  );
  // Normal yaş L0’da; VT gövdede yalnızca stale CTA (reanalyze yanında).
  if (!fresh || fresh.days == null || !fresh.stale) {
    dom.resultVtFreshness.hidden = true;
    dom.resultVtFreshness.textContent = '';
    dom.resultVtFreshness.className = 'result-vt-freshness';
    dom.resultVtFreshness.removeAttribute('title');
    return;
  }
  dom.resultVtFreshness.hidden = false;
  dom.resultVtFreshness.textContent = t('analysisFreshnessStale');
  dom.resultVtFreshness.className = 'result-vt-freshness is-stale';
  dom.resultVtFreshness.title = t('analysisFreshnessStale');
}

/** VT boş/hata özeti — not-found bilgi, errorKey, yoksa jenerik stats yok. */
function vtEmptyOrErrorMessage(payload: ScanResultPayload): string {
  if (resolveVtUiField(payload, 'vtNotFound') === true) {
    const kind =
      resolveVtUiField<string>(payload, 'vtNotFoundKind') ||
      String(payload.iocKind || '').trim();
    return t('resultVtNotFound', { kind });
  }
  const slot = getPeerSlot(payload, 'vt');
  const errorKey = slot?.errorKey;
  if (errorKey && t(errorKey) !== errorKey) {
    return t(errorKey, slot?.errorVars);
  }
  return t('resultVtNoStats');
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

function updateVtInlineSummary(payload: ScanResultPayload): void {
  if (!dom.resultVtInlineSummary) {
    return;
  }
  if (payload.vtUnavailable) {
    dom.resultVtInlineSummary.textContent = t('vtNotConfiguredShort');
    return;
  }
  const vtStatus = peerSlotStatus(payload, 'vt');
  if (vtStatus === 'error' || vtStatus === 'disabled') {
    dom.resultVtInlineSummary.textContent = vtEmptyOrErrorMessage(payload);
    return;
  }
  const pending =
    vtStatus === 'pending' ||
    isPeerPending(payload, 'vt') ||
    (Array.isArray(payload.pendingPeers) && payload.pendingPeers.includes('vt'));
  if (pending) {
    dom.resultVtInlineSummary.textContent = '…';
    return;
  }
  const totals = engineTotals(resolveVtStats(payload));
  if (totals.sum <= 0) {
    if (resolveVtUiField(payload, 'vtNotFound') === true) {
      dom.resultVtInlineSummary.textContent = t('resultVtNotFoundShort');
    } else {
      dom.resultVtInlineSummary.textContent = vtEmptyOrErrorMessage(payload);
    }
    return;
  }
  const vtLevel =
    resolveVtUiField<string>(payload, 'threatLevelVt') ||
    payload.threatLevelVt ||
    vtThreatFromStats(resolveVtStats(payload));
  dom.resultVtInlineSummary.textContent = `${t('chartRatioLine', { d: totals.detected, sum: totals.sum })} · ${threatLabelFromLevel(vtLevel)}`;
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
      clearElement(dom.resultVtEmpty);
      const title = document.createElement('span');
      title.className = 'result-threat-empty-title';
      title.textContent = vtEmptyOrErrorMessage(payload);
      dom.resultVtEmpty.appendChild(title);
      if (resolveVtUiField(payload, 'vtNotFound') === true) {
        const hint = document.createElement('span');
        hint.className = 'result-threat-empty-hint';
        hint.textContent = t('resultVtNotFoundHint');
        dom.resultVtEmpty.appendChild(hint);
      }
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
    dom.resultChartLegend.hidden = true;
    dom.resultChartLegend.textContent = '';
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

/** VT grafiği, peer kartları (catalog sırası) ve özel kararı birleştiren ana tehdit paneli. */
export function renderThreatDashboard(payload: ScanResultPayload): void {
  ensurePeerCardRenderersRegistered();
  const showUsom = shouldShowUsomCard(payload);
  mountPeerSlots(payload);
  renderPeerThreatCards(payload);
  syncVtReanalyzeButton(payload);
  const hasVt = renderResultChart(resolveVtStats(payload), payload);
  const hasVtPanel = hasVt || !!payload.vtUnavailable;
  const hasAbuseData = shouldShowAbuseCard(payload);
  const hasUsomPanel = showUsom;
  renderProvenanceRail(payload);
  renderTrustHint(payload);
  renderL0Freshness(payload);
  applyDominantPeerOpenPolicy(payload);
  if (!dom.resultThreatDashboard && !dom.resultPeerSlots) {
    updateHybridVerdict(payload);
    updateAbuseInlineSummary(payload);
    updateUsomInlineSummary(payload);
    return;
  }
  const host = dom.resultPeerSlots || dom.resultThreatDashboard;
  if (host) {
    const hasPendingPeer =
      getMountedPeerIds().length > 0 ||
      isPeerPending(payload, 'vt') ||
      isPeerPending(payload, 'abuse') ||
      isPeerPending(payload, 'usom') ||
      (Array.isArray(payload.pendingPeers) && payload.pendingPeers.length > 0) ||
      payload.asyncPeersPending === true;
    host.hidden = !hasVtPanel && !hasAbuseData && !hasUsomPanel && !hasPendingPeer;
    host.classList.toggle('is-usom-scan', showUsom);
  }
  updateHybridVerdict(payload);
  updateAbuseInlineSummary(payload);
  updateUsomInlineSummary(payload);
}
