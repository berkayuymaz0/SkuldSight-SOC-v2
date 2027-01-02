// VT tehdit paneli — grafik, özel karar ve dashboard orchestration.

import { lang, t } from '@/i18n';

import { vtThreatFromStats } from '@/shared/threat-level';
import { cleanVerdictBlocker } from '@/shared/scan/aggregate-threat';
import {
  getPeerSlot,
  isVtUnavailable,
  resolveVtStats,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { localizedIocKind } from '@/shared/summary/fields';

import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import { appendFragment, clearElement } from '@/ui/popup/helpers';

import { renderPeerThreatCards, ensurePeerCardRenderersRegistered } from './cards';
import {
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
import { scanIocKey } from './peer-open-policy';
import {
  applyDominantPeerOpenPolicy,
  getMountedPeerIds,
  mountPeerSlots,
} from './peer-shell';
import {
  renderCoverageLine,
  renderL0Freshness,
  renderProvenanceRail,
  renderTrustHint,
} from './provenance-rail';
export { threatLabelFromLevel } from './render-context-shared';

export function peerBodiesForStream(streamPartial?: boolean): 'all' | 'selected' {
  return streamPartial ? 'selected' : 'all';
}
export {
  canVtReanalyze,
  clearVtReanalyzeStatus,
  showVtReanalyzeStatus,
  syncVtReanalyzeButton,
} from './render-vt-reanalyze';
export { renderEngineThreatBlock, renderHeroFromPayload } from './render-hero-engine';
import { syncVtReanalyzeButton } from './render-vt-reanalyze';
import { syncPeerRetryButtons } from './peer-retry';

function updateHybridVerdict(payload: ScanResultPayload): void {
  if (!dom.resultVerdict) {
    return;
  }
  const combined = normalizeUiThreatLevel(payload.threatLevel);
  dom.resultVerdict.className = `result-verdict is-${combined}`;
  dom.resultVerdict.textContent = combined === 'neutral'
    ? neutralVerdictLabel(payload)
    : threatLabelFromLevel(combined);
}

/**
 * No hostile signal yet: say why there is no "clean" either — still scanning,
 * or a source that matters gave no answer — instead of a bare "neutral".
 */
function neutralVerdictLabel(payload: ScanResultPayload): string {
  if (Array.isArray(payload.pendingPeers) && payload.pendingPeers.length > 0) {
    return t('threatScanning');
  }
  const blocker = cleanVerdictBlocker(payload.presentation?.cards ?? []);
  if (blocker === 'pending') return t('threatScanning');
  if (blocker) return t('threatIncomplete');
  return threatLabelFromLevel('neutral');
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
    return t('resultVtNotFound', { kind: localizedIocKind(kind, t) });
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
  if (isVtUnavailable(payload)) {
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
    isPeerPending(payload, 'vt');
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
    vtThreatFromStats(resolveVtStats(payload));
  dom.resultVtInlineSummary.textContent = `${t('chartRatioLine', { d: totals.detected, sum: totals.sum })} · ${threatLabelFromLevel(vtLevel)}`;
}

let lastVtChartSig = '';

/** Drop VT chart skip-cache on IoC / lang remount. */
export function clearVtChartSignature(): void {
  lastVtChartSig = '';
}

function vtChartSignature(
  stats: Record<string, number | undefined> | undefined,
  payload: ScanResultPayload,
): string {
  const totals = engineTotals(stats);
  const fresh = resolveVtUiField<{ stale?: boolean; days?: number }>(
    payload,
    'analysisFreshness',
  );
  return [
    lang(),
    String(payload.iocKind || ''),
    String(payload.ioc || ''),
    peerSlotStatus(payload, 'vt') ?? '',
    totals.sum,
    totals.mal,
    totals.susp,
    totals.und,
    totals.other,
    resolveVtUiField(payload, 'vtNotFound') === true ? '1' : '0',
    fresh?.stale === true ? '1' : '0',
    String(fresh?.days ?? ''),
  ].join('|');
}

function renderResultChart(
  stats: Record<string, number | undefined> | undefined,
  payload: ScanResultPayload,
): boolean {
  const totals = engineTotals(stats);
  if (!dom.resultChart || !dom.resultChartBar) {
    return false;
  }
  const chartSig = vtChartSignature(stats, payload);
  if (chartSig === lastVtChartSig && totals.sum > 0 && !dom.resultChart.hidden) {
    return true;
  }
  lastVtChartSig = chartSig;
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
      chip.className = `result-chart-stat ${m.val > 0 ? m.cls : 'is-other'}`;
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

let lastDashboardIocKey = '';

/** VT grafiği, peer kartları (catalog sırası) ve özel kararı birleştiren ana tehdit paneli. */
export function renderThreatDashboard(
  payload: ScanResultPayload,
  opts: { streamPartial?: boolean } = {},
): void {
  ensurePeerCardRenderersRegistered();
  const iocKey = scanIocKey(payload);
  if (iocKey !== lastDashboardIocKey) {
    lastDashboardIocKey = iocKey;
    clearVtChartSignature();
  }
  const caption = dom.resultPeerSlots?.querySelector('.result-chart-caption');
  if (caption) caption.textContent = t('resultVtEnginesCaption');
  if (dom.btnVtReanalyze) {
    dom.btnVtReanalyze.title = t('vtReanalyzeTitle');
    dom.btnVtReanalyze.setAttribute('aria-label', t('vtReanalyzeTitle'));
  }
  const showUsom = shouldShowUsomCard(payload);
  // Body sig cache cleared sync inside mountPeerSlots on IoC change.
  mountPeerSlots(payload);
  renderPeerThreatCards(payload, {
    bodies: peerBodiesForStream(opts.streamPartial),
  });
  syncPeerRetryButtons(payload);
  syncVtReanalyzeButton(payload);
  const hasVt = renderResultChart(resolveVtStats(payload), payload);
  const hasVtPanel = hasVt || isVtUnavailable(payload);
  const hasAbuseData = shouldShowAbuseCard(payload);
  const hasUsomPanel = showUsom;
  renderProvenanceRail(payload);
  renderCoverageLine(payload);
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
