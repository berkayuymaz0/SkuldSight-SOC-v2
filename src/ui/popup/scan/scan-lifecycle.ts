// Tekil/batch tarama port ve timer yaşam döngüsü yardımcıları.

import { finalizePendingOnUserCancel } from '@/shared/scan/finalize-pending-payload';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import { setLoading } from '@/ui/popup/helpers';
import { renderResult } from '@/ui/popup/result';
import { dom, popupState, type ScanResultPayload } from '@/ui/popup/state';

export function clearSingleScanTimer(forSession?: number): void {
  if (popupState.singleScanTimer === null) {
    return;
  }
  if (forSession !== undefined && popupState.singleScanTimerSessionId !== forSession) {
    return;
  }
  window.clearTimeout(popupState.singleScanTimer);
  popupState.singleScanTimer = null;
}

export function clearSingleScanPort(): void {
  popupState.singleScanPort = null;
}

export function clearBatchPort(): void {
  popupState.batchPort = null;
}

export function disconnectActiveSingleScanPort(): void {
  if (!popupState.singleScanPort) {
    return;
  }
  const port = popupState.singleScanPort;
  clearSingleScanPort();
  try {
    port.disconnect();
  } catch {
    /* ignore */
  }
}

export function disconnectActiveBatchPort(onAfterClear?: () => void): void {
  if (!popupState.batchPort) {
    return;
  }
  const port = popupState.batchPort;
  clearBatchPort();
  onAfterClear?.();
  try {
    port.disconnect();
  } catch {
    /* ignore */
  }
}

function syncBatchStopButtonHidden(): void {
  if (!dom.btnBatchStop) {
    return;
  }
  dom.btnBatchStop.hidden = true;
  dom.btnBatchStop.disabled = true;
}

/** Tekil Stop: layout yerini korur (visibility); running=false iken slot rezervli. */
export function setSingleStopRunning(running: boolean): void {
  if (!dom.btnSingleStop) {
    return;
  }
  dom.btnSingleStop.hidden = false;
  dom.btnSingleStop.classList.toggle('is-slot-reserved', !running);
  dom.btnSingleStop.disabled = !running;
  dom.btnSingleStop.setAttribute('aria-hidden', running ? 'false' : 'true');
}

function syncSingleStopButtonHidden(): void {
  setSingleStopRunning(false);
}

/** Açık tekil/batch taramalarını iptal eder; recent açma / boş Search gibi dış akışlar için. */
export function cancelInFlightScans(): void {
  const last = popupState.lastResultPayload;
  const needsSoftFinalize = !!(last && hasAnyPendingPeer(last));

  popupState.scanSessionId += 1;
  popupState.singleUserCancelled = true;
  disconnectActiveSingleScanPort();
  disconnectActiveBatchPort(() => {
    syncBatchStopButtonHidden();
  });
  // Batch port yoksa bile Stop UI'sini kapat (önceki cancel yarışı).
  syncBatchStopButtonHidden();
  syncSingleStopButtonHidden();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  popupState.batchUserCancelled = false;
  clearSingleScanTimer();

  if (needsSoftFinalize && last) {
    const finalized = finalizePendingOnUserCancel(last) as ScanResultPayload;
    popupState.lastResultPayload = finalized;
    renderResult(finalized);
  }

  popupState.singleUserCancelled = false;
  // Callers previously had to remember this separately — bake it in so scan button
  // never stays stuck disabled/aria-busy after a cancel path.
  setLoading(false);
}
