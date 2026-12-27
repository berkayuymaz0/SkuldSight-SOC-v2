// Özet kopyalama ve sonuç paneli yaşam döngüsü — kuyruk rozeti, kapatma ve bekleyen context taraması.

import { t } from '@/i18n';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import { showScannedIoc } from '@/ui/popup/helpers/scan-form';
import { finalizePendingScanPayload } from '@/shared/scan/finalize-pending-payload';
import { isNoMatchScanFailure, promoteNoMatchScanResult } from '@/shared/scan/no-match';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import { PHASE_B_TIMEOUT_MS } from '@/shared/scan/timeouts';
import { storageRemove } from '@/shared/storage-gateway';
import { renderCopySummary, type CopySummaryProfileId } from '@/shared/summary';
import {
  CONTEXT_SCAN_RESULT_KEY,
  dom,
  popupState,
} from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import {
  clearScanHadResult,
  collapseScanInput,
  ensureScanInputExpandedAndFocus,
  hideError,
  sendToBackground,
  setScanInputExpanded,
  showError,
  syncScanResultOpenClass,
} from '@/ui/popup/helpers';
import { setSingleStopRunning } from '@/ui/popup/scan/scan-lifecycle';
import { renderResult } from './render-card';
import {
  clearMountedPeers,
  clearProvenanceRail,
  clearVtReanalyzeStatus,
  syncAbuseCardVisibility,
  syncVtReanalyzeButton,
} from './threat';

/** Kullanıcı ayarlarına göre tarama sonucundan panoya kopyalanacak çok satırlı özet üretir. */
export function buildPopupCopySummary(payload: ScanResultPayload, profile?: CopySummaryProfileId): string {
  return renderCopySummary(payload, {
    translate: t,
    config: popupState.copySummaryConfig || undefined,
    profile,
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
  } catch (err) {
    logPopupError('popup:queueBadge', err);
  }
}
/** Kuyruk rozetini periyodik olarak güncellemek için interval başlatır. */
export function startQueuePoll(): void {
  stopQueuePoll();
  void updateQueueBadge();
  const QUEUE_BADGE_POLL_MS = 5_000;
  popupState.queueTimer = window.setInterval(() => void updateQueueBadge(), QUEUE_BADGE_POLL_MS);
}
/** Kuyruk rozeti periyodik güncellemesini durdurur. */
export function stopQueuePoll(): void {
  if (popupState.queueTimer !== null) {
    window.clearInterval(popupState.queueTimer);
    popupState.queueTimer = null;
  }
}
/** The card is being replaced or closed, so there is no list to go back to. */
export function leaveBatchLineDetail(): void {
  popupState.batchDetailOpen = false;
  if (dom.btnBatchBack) dom.btnBatchBack.hidden = true;
}

/** A closed scan still running in the background would write its result back once more. */
let dismissedWhilePending: { ioc: string; until: number } | null = null;

/** Kapatılan sonuç bir sonraki açılışta geri gelmesin. */
export function forgetPinnedResult(): void {
  const last = popupState.lastResultPayload;
  dismissedWhilePending =
    last?.ioc && hasAnyPendingPeer(last)
      ? { ioc: last.ioc, until: Date.now() + PHASE_B_TIMEOUT_MS }
      : null;
  void storageRemove(CONTEXT_SCAN_RESULT_KEY);
}

function isDismissed(payload: ScanResultPayload): boolean {
  if (!dismissedWhilePending || dismissedWhilePending.ioc !== payload.ioc) return false;
  if (Date.now() > dismissedWhilePending.until) {
    dismissedWhilePending = null;
    return false;
  }
  if (!hasAnyPendingPeer(payload)) {
    dismissedWhilePending = null;
    void storageRemove(CONTEXT_SCAN_RESULT_KEY);
  }
  return true;
}

/** Sonuç panelini kapatır; son payload ve VT yeniden analiz durumunu sıfırlar. */
export function closeResult(): void {
  leaveBatchLineDetail();
  clearContextPhaseBWatchdog();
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
  syncScanResultOpenClass();
  // Compact body is display:none — expand first so focus is not lost.
  ensureScanInputExpandedAndFocus('input');
}
/** Sonuç görünümünü kapatır ve hata mesajını temizler. */
export function dismissScanResultView(): void {
  clearContextPhaseBWatchdog();
  closeResult();
  hideError();
}
/** Popup her açıldığında tarama girişini genişletir ve önceki sonuç/batch görünümünü temizler. */
export function resetScanPanelOnOpen(): void {
  clearScanHadResult();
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
  setSingleStopRunning(false);
}
/** Sayfa-içi taramadan gelen bekleyen sonucu gösterir veya hatayı yansıtır. */
export function showPendingContextScan(row: { ioc?: string; payload?: ScanResultPayload }): void {
  if (!row?.payload) {
    return;
  }
  leaveBatchLineDetail();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  const iocText = row.ioc || row.payload.ioc || '';
  // A result from the page or context menu must not erase what is being typed here.
  if (iocText && !popupState.inputHasDraft) {
    showScannedIoc(iocText);
  }
  const payload = row.payload;
  if (payload.ok || hasAnyPendingPeer(payload)) {
    renderResult(payload);
    return;
  }
  if (isNoMatchScanFailure(payload)) {
    renderResult(promoteNoMatchScanResult(payload) as ScanResultPayload);
    return;
  }
  dismissScanResultView();
  if (payload.error || payload.errorKey) {
    showError(payload);
    collapseScanInput();
  }
}
let contextPhaseBWatchdog: ReturnType<typeof setTimeout> | null = null;

/** Clear the context-scan Phase B watchdog (new consume, unmount, or terminalize). */
function clearContextPhaseBWatchdog(): void {
  if (contextPhaseBWatchdog != null) {
    clearTimeout(contextPhaseBWatchdog);
    contextPhaseBWatchdog = null;
  }
}

function armContextPhaseBWatchdog(
  row: { payload?: ScanResultPayload; ts?: number },
  remainingMs: number,
): void {
  clearContextPhaseBWatchdog();
  const sessionAtStart = popupState.scanSessionId;
  contextPhaseBWatchdog = setTimeout(() => {
    contextPhaseBWatchdog = null;
    if (
      popupState.singleScanPort || popupState.batchPort ||
      popupState.scanSessionId !== sessionAtStart ||
      popupState.lastResultPayload !== row.payload
    ) return;
    const current = row.payload;
    if (!current || !hasAnyPendingPeer(current)) {
      return;
    }
    const finalized = finalizePendingScanPayload(current) as ScanResultPayload;
    row.payload = finalized;
    showPendingContextScan(row);
    void storageRemove(CONTEXT_SCAN_RESULT_KEY);
  }, Math.max(0, remainingMs));
}

/**
 * Whether a shared result is new to this surface. Updates of the scan running here, or of the
 * result already on the card, must not pull the reader back from another tab.
 */
export function isNewContextResult(payload: ScanResultPayload): boolean {
  if (popupState.singleScanPort || popupState.batchPort) return false;
  // Closed here a moment ago: consumePendingContextScan will not show it either.
  if (dismissedWhilePending && dismissedWhilePending.ioc === payload.ioc && Date.now() <= dismissedWhilePending.until) {
    return false;
  }
  const shown = popupState.lastResultPayload;
  return shown?.ioc !== payload.ioc || shown?.iocKind !== payload.iocKind;
}

/** Bekleyen context taramasını UI'da gösterir; final ise storage kaydını tüketerek siler. */
export function consumePendingContextScan(row: {
  payload?: ScanResultPayload;
  ts?: number;
}): void {
  // The active local port owns this surface; shared updates may belong to another tab.
  if (popupState.singleScanPort || popupState.batchPort) return;
  if (!row?.payload || isDismissed(row.payload)) {
    return;
  }
  clearContextPhaseBWatchdog();
  let payload = row.payload;
  const stillPending = hasAnyPendingPeer(payload);
  // Live progressive bridge: keep storage while peers are still pending and the row is fresh
  // so Phase B writes can stream in. Only terminalize stale/orphan pending rows.
  const ts = typeof row.ts === 'number' ? row.ts : 0;
  const ageMs = ts ? Date.now() - ts : PHASE_B_TIMEOUT_MS;
  const isStale = !ts || ageMs > PHASE_B_TIMEOUT_MS;
  if (stillPending && !isStale) {
    showPendingContextScan(row);
    // SW restart / Phase B never written: don't rely on reopen alone — arm remaining budget.
    armContextPhaseBWatchdog(row, PHASE_B_TIMEOUT_MS - ageMs);
    return;
  }
  if (stillPending) {
    payload = finalizePendingScanPayload(payload) as ScanResultPayload;
    row.payload = payload;
  }
  showPendingContextScan(row);
  void storageRemove(CONTEXT_SCAN_RESULT_KEY);
}
