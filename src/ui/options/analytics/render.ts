// Options analitik paneli: KPI'lar, tehdit dağılımı, IoC türleri, aktivite zaman çizelgesi ve batch özeti.

import { defaultAbuseAnalytics } from '@/shared/analytics';

import {
  chromeErrorMessage,
  serialize,
  setAnalyticsBusy,
  showToast,
  storageGet,
  summarizeBatch,
  t,
} from '../settings';
import { ANALYTICS_KEY, dom, OPTIONS_DASHBOARD_KEYS, state } from '../state';
import { renderBars, renderBatch, renderDonut, renderTimeline } from './charts';
import { buildAnalyticsView, kindLabel } from './view-model';

/** Üst KPI kartlarına toplam tarama, tehdit ve Abuse özet sayılarını yazar. */
function renderKpis(a: ReturnType<typeof buildAnalyticsView>): void {
  if (dom.kpiTotal) dom.kpiTotal.textContent = String(a.totalScans);
  if (dom.kpiMal) dom.kpiMal.textContent = String(a.threats.malicious);
  if (dom.kpiSusp) dom.kpiSusp.textContent = String(a.threats.suspicious);
  if (dom.kpiKind) {
    dom.kpiKind.textContent = a.topKind ? kindLabel(a.topKind) : '—';
  }
  if (dom.kpiKindSub) {
    dom.kpiKindSub.textContent = a.topKind
      ? t('optKpiTopKindCount', { n: a.topKindCount })
      : t('optKpiTopKindSub');
  }
  const abuse = a.abuse || defaultAbuseAnalytics();
  if (dom.kpiAbuseLookups) {
    dom.kpiAbuseLookups.textContent = String(abuse.lookups || 0);
  }
  if (dom.kpiAbuseSub) {
    dom.kpiAbuseSub.textContent = t('optKpiAbuseSubCounts', {
      high: abuse.high || 0,
      elevated: abuse.elevated || 0,
    });
  }
}
/** Tüm analitik bileşenleri günceller; değişmeyen grafikleri imza ile atlar. */
export function renderAnalytics(analyticsRaw: unknown, batches: unknown, force?: boolean): void {
  const view = buildAnalyticsView(analyticsRaw, batches);
  const kpiSig = serialize({
    totalScans: view.totalScans,
    malicious: view.threats.malicious,
    suspicious: view.threats.suspicious,
    topKind: view.topKind,
    topKindCount: view.topKindCount,
    abuse: view.abuse,
  });
  if (force || kpiSig !== state.lastKpiSig) {
    renderKpis(view);
    state.lastKpiSig = kpiSig;
  }

  const donutSig = serialize(view.threats);
  if (force || donutSig !== state.lastDonutSig) {
    renderDonut(dom.chartDonut, dom.chartDonutLegend, view.threats);
    state.lastDonutSig = donutSig;
  }

  const barsSig = serialize(view.byKind);
  if (force || barsSig !== state.lastBarsSig) {
    renderBars(dom.chartBars, view.byKind);
    state.lastBarsSig = barsSig;
  }

  const timelineSig = serialize(view.days.map((d) => d.count));
  if (force || timelineSig !== state.lastTimelineSig) {
    renderTimeline(dom.chartTimeline, view.days);
    state.lastTimelineSig = timelineSig;
  }

  const batchSig = serialize(summarizeBatch(view.latestBatch));
  if (force || batchSig !== state.lastBatchSig) {
    renderBatch(dom.chartBatch, dom.chartBatchLegend, dom.chartBatchMeta, view.latestBatch);
    state.lastBatchSig = batchSig;
  }
}
/** Storage'dan analytics verisini okuyup paneli yeniden çizer. */
export function refreshAnalytics(force?: boolean): void {
  setAnalyticsBusy(true);
  void storageGet([...OPTIONS_DASHBOARD_KEYS])
    .then((data) => {
      state.lastAnalyticsSnapshot = {
        analytics: data[ANALYTICS_KEY],
        batches: data.vtBatchHistory,
      };
      renderAnalytics(data[ANALYTICS_KEY], data.vtBatchHistory, force === true);
    })
    .catch((err) => {
      console.error('[SkuldSight:options:analyticsRefresh]', err);
      showToast(chromeErrorMessage(t('toastErrAnalyticsRefresh')));
    })
    .finally(() => {
      setAnalyticsBusy(false);
    });
}
