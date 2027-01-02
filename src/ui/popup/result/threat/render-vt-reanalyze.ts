// VT yeniden analiz düğmesi ve durum satırı.

import { t } from '@/i18n';

import { dom, popupState } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';
import { isVtUnavailable } from '@/shared/scan/peer-slot-read';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';

function canVtReanalyzePayload(payload: ScanResultPayload | null): boolean {
  if (
    !payload ||
    payload.ok !== true ||
    !payload.ioc ||
    !payload.iocKind ||
    !['ip', 'domain', 'url', 'file'].includes(payload.iocKind)
  ) {
    return false;
  }
  if (isVtUnavailable(payload)) {
    return false;
  }
  const status = peerSlotStatus(payload, 'vt');
  if (status === 'disabled' || status === 'error' || status === 'skipped' || isPeerPending(payload, 'vt')) {
    return false;
  }
  return true;
}

/** VT yeniden analiz durum satırını gizler ve stil sınıflarını temizler. */
export function clearVtReanalyzeStatus(): void {
  if (!dom.vtReanalyzeStatus) {
    return;
  }
  dom.vtReanalyzeStatus.hidden = true;
  dom.vtReanalyzeStatus.textContent = '';
  dom.vtReanalyzeStatus.classList.remove('is-success', 'is-error', 'is-pending');
}

/** VT yeniden analiz ilerleme/başarı/hata mesajını durum satırında gösterir. */
export function showVtReanalyzeStatus(message: string, tone: 'error' | 'pending' | 'success'): void {
  if (!dom.vtReanalyzeStatus) {
    return;
  }
  const msg = String(message || '').trim();
  if (!msg) {
    clearVtReanalyzeStatus();
    return;
  }
  dom.vtReanalyzeStatus.textContent = msg;
  dom.vtReanalyzeStatus.hidden = false;
  dom.vtReanalyzeStatus.classList.remove('is-success', 'is-error', 'is-pending');
  dom.vtReanalyzeStatus.classList.add(tone === 'error' ? 'is-error' : tone === 'pending' ? 'is-pending' : 'is-success');
}

/** VT yeniden analiz düğmesinin görünürlüğünü ve IoC değişiminde durum sıfırlamasını yönetir. */
export function syncVtReanalyzeButton(payload: ScanResultPayload | null): void {
  if (!dom.btnVtReanalyze) {
    return;
  }
  const show = canVtReanalyzePayload(payload);
  dom.btnVtReanalyze.hidden = !show;
  if (!show) {
    dom.btnVtReanalyze.disabled = false;
    dom.btnVtReanalyze.removeAttribute('aria-busy');
    clearVtReanalyzeStatus();
    popupState.vtReanalyzeStatusIocKey = '';
    return;
  }
  const statusKey = `${payload!.iocKind}:${payload!.ioc}`;
  if (statusKey !== popupState.vtReanalyzeStatusIocKey) {
    clearVtReanalyzeStatus();
    popupState.vtReanalyzeStatusIocKey = statusKey;
    dom.btnVtReanalyze.disabled = false;
    dom.btnVtReanalyze.removeAttribute('aria-busy');
  }
  dom.btnVtReanalyze.title = t('vtReanalyzeTitle');
  dom.btnVtReanalyze.setAttribute('aria-label', t('vtReanalyzeTitle'));
}

/** Mevcut sonuç için VT yeniden analiz isteğinin gönderilip gönderilemeyeceğini döndürür. */
export function canVtReanalyze(payload: ScanResultPayload | null): boolean {
  return canVtReanalyzePayload(payload);
}
