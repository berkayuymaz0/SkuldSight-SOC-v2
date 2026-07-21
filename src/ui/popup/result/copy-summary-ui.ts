// Özet kopyalama ve sonuç paneli yaşam döngüsü — kuyruk rozeti, kapatma ve bekleyen context taraması.

import { t } from '@/i18n';
import { storageRemove } from '@/shared/storage-gateway';
import { renderCopySummary } from '@/shared/summary';
import {
  CONTEXT_SCAN_RESULT_KEY,
  dom,
  popupState,
} from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import {
  collapseScanInput,
  hideError,
  sendToBackground,
  setScanInputExpanded,
  showError,
} from '@/ui/popup/helpers';
import { renderResult } from './render-card';
import {
  clearMountedPeers,
  clearProvenanceRail,
  clearVtReanalyzeStatus,
  syncAbuseCardVisibility,
  syncVtReanalyzeButton,
} from './threat';

/** Kullanıcı ayarlarına göre tarama sonucundan panoya kopyalanacak çok satırlı özet üretir. */
export function buildSummaryLine(payload: ScanResultPayload): string {
  return renderCopySummary(payload, {
    translate: t,
    config: popupState.copySummaryConfig || undefined,
  });
}

/** Background kuyruğundaki bekleyen tarama sayısını rozet olarak gösterir. */
export async function updateQueueBadge(): Promise<void> {
  try {
    const res = await sendToBackground<{ pending?: number }>('GET_QUEUE');
    const n = Number(res?.pending) || 0;
    if (!dom.queueBadge) {
      return;
    }
    if (n > 0) {
      dom.queueBadge.hidden = false;
      dom.queueBadge.textContent = n === 1 ? t('queueOne') : t('queueMany', { n });
    } else {
      dom.queueBadge.hidden = true;
    }
  } catch {
    /* ignore */
  }
}
/** Kuyruk rozetini periyodik olarak güncellemek için interval başlatır. */
export function startQueuePoll(): void {
  stopQueuePoll();
  void updateQueueBadge();
  popupState.queueTimer = window.setInterval(() => void updateQueueBadge(), 5000);
}
/** Kuyruk rozeti periyodik güncellemesini durdurur. */
export function stopQueuePoll(): void {
  if (popupState.queueTimer !== null) {
    window.clearInterval(popupState.queueTimer);
    popupState.queueTimer = null;
  }
}
/** Sonuç panelini kapatır; son payload ve VT yeniden analiz durumunu sıfırlar. */
export function closeResult(): void {
  if (dom.resultWrap) {
    dom.resultWrap.hidden = true;
  }
  if (dom.resultCard) {
    dom.resultCard.hidden = false;
  }
  popupState.lastResultPayload = null;
  clearMountedPeers();
  clearProvenanceRail();
  syncAbuseCardVisibility(null);
  syncVtReanalyzeButton(null);
  clearVtReanalyzeStatus();
  popupState.vtReanalyzeStatusIocKey = '';
}
/** Sonuç görünümünü kapatır ve hata mesajını temizler. */
export function dismissScanResultView(): void {
  closeResult();
  hideError();
}
/** Popup her açıldığında tarama girişini genişletir ve önceki sonuç/batch görünümünü temizler. */
export function resetScanPanelOnOpen(): void {
  setScanInputExpanded(true);
  dismissScanResultView();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  if (dom.btnBatchDownload) {
    dom.btnBatchDownload.hidden = true;
  }
  if (dom.btnBatchStop) {
    dom.btnBatchStop.hidden = true;
    dom.btnBatchStop.disabled = true;
  }
}
/** Sayfa-içi taramadan gelen bekleyen sonucu gösterir veya hatayı yansıtır. */
export function showPendingContextScan(row: { ioc?: string; payload?: ScanResultPayload }): void {
  if (!row?.payload) {
    return;
  }
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  const iocText = row.ioc || row.payload.ioc || '';
  if (dom.input && iocText) {
    dom.input.value = iocText;
  }
  const payload = row.payload;
  if (payload.ok) {
    renderResult(payload);
    return;
  }
  dismissScanResultView();
  if (payload.error || payload.errorKey) {
    showError(payload);
    collapseScanInput();
  }
}
/** Bekleyen context taramasını UI'da gösterir; final ise storage kaydını tüketerek siler. */
export function consumePendingContextScan(row: { payload?: ScanResultPayload }): void {
  if (!row?.payload) {
    return;
  }
  showPendingContextScan(row);
  const payload = row.payload;
  const stillPending =
    payload.asyncPeersPending === true ||
    (Array.isArray(payload.pendingPeers) && payload.pendingPeers.length > 0);
  // Partial streaming güncellemelerinde kaydı tut — sonraki peer sonuçları gelsin
  if (!stillPending) {
    void storageRemove(CONTEXT_SCAN_RESULT_KEY);
  }
}
