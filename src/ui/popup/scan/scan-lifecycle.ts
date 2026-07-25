// Tekil/batch tarama port ve timer yaşam döngüsü yardımcıları.

import { setLoading } from '@/ui/popup/helpers';
import { dom, popupState } from '@/ui/popup/state';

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

/** Açık tekil/batch taramalarını iptal eder; recent açma / boş Search gibi dış akışlar için. */
export function cancelInFlightScans(): void {
  popupState.scanSessionId += 1;
  disconnectActiveSingleScanPort();
  disconnectActiveBatchPort(() => {
    syncBatchStopButtonHidden();
  });
  // Batch port yoksa bile Stop UI'sini kapat (önceki cancel yarışı).
  syncBatchStopButtonHidden();
  if (dom.batchWrap) {
    dom.batchWrap.hidden = true;
  }
  popupState.batchUserCancelled = false;
  clearSingleScanTimer();
  // Callers previously had to remember this separately — bake it in so scan button
  // never stays stuck disabled/aria-busy after a cancel path.
  setLoading(false);
}
