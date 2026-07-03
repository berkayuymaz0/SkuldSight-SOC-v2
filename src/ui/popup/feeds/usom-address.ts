// USOM zararlı bağlantılar sekmesi — uzaktan arama ve sonuç listesi.

import { t } from '@/i18n';
import type { UsomAddressSearchPayload, UsomAddressSearchResponse } from '@/core/schemas/feeds';

import { dom, popupState } from '@/ui/popup/state';

import { appendFragment, clearElement, sendToBackground } from '@/ui/popup/ui-helpers';

import { formatNewsDate } from './shared';

export type UsomView = 'alerts' | 'addresses';

function setUsomAddrStatus(message: string, isError = false): void {
  if (!dom.usomAddrStatus) {
    return;
  }
  if (!message) {
    dom.usomAddrStatus.hidden = true;
    dom.usomAddrStatus.textContent = '';
    dom.usomAddrStatus.classList.remove('is-error');
    return;
  }
  dom.usomAddrStatus.hidden = false;
  dom.usomAddrStatus.textContent = message;
  dom.usomAddrStatus.classList.toggle('is-error', isError);
}

export function syncUsomViewUi(): void {
  const view = popupState.usomView;
  if (dom.usomSegAlerts) {
    dom.usomSegAlerts.classList.toggle('is-active', view === 'alerts');
    dom.usomSegAlerts.setAttribute('aria-pressed', view === 'alerts' ? 'true' : 'false');
  }
  if (dom.usomSegAddresses) {
    dom.usomSegAddresses.classList.toggle('is-active', view === 'addresses');
    dom.usomSegAddresses.setAttribute('aria-pressed', view === 'addresses' ? 'true' : 'false');
  }
  if (dom.usomViewAlerts) {
    dom.usomViewAlerts.hidden = view !== 'alerts';
  }
  if (dom.usomViewAddresses) {
    dom.usomViewAddresses.hidden = view !== 'addresses';
  }
}

// Arama yapılmadan önce kullanıcıya yönlendiren ipucu metnini gösterir.
function showUsomAddrHint(): void {
  if (dom.usomAddrEmpty) {
    dom.usomAddrEmpty.hidden = false;
    dom.usomAddrEmpty.textContent = t('usomAddrHint');
  }
  setUsomAddrStatus('', false);
}

export function setUsomView(next: UsomView): void {
  popupState.usomView = next;
  syncUsomViewUi();
  if (next === 'addresses' && !popupState.lastUsomAddrResult) {
    showUsomAddrHint();
  }
}

export function renderUsomAddresses(payload: UsomAddressSearchResponse | null): void {
  if (!dom.usomAddrList || !dom.usomAddrEmpty) {
    return;
  }
  popupState.lastUsomAddrResult = payload;
  const models = payload?.ok && Array.isArray(payload.models) ? payload.models : [];
  clearElement(dom.usomAddrList);
  if (!models.length) {
    dom.usomAddrEmpty.hidden = false;
    dom.usomAddrEmpty.textContent = t('usomAddrEmpty');
  } else {
    dom.usomAddrEmpty.hidden = true;
    const rows = models.map((item) => {
      const li = document.createElement('li');
      li.className = 'usom-item usom-addr-item';
      const title = document.createElement('p');
      title.className = 'usom-item-title';
      title.textContent = String(item.url || '');
      const meta = document.createElement('p');
      meta.className = 'usom-item-meta';
      const parts = [
        item.type ? String(item.type) : '',
        item.source ? String(item.source) : '',
        item.criticality_level != null ? `${t('usomFieldCriticality')}: ${item.criticality_level}` : '',
        item.date ? formatNewsDate(item.date) : '',
      ].filter(Boolean);
      meta.textContent = parts.join(' · ');
      if (item.desc) {
        const desc = document.createElement('p');
        desc.className = 'usom-addr-desc';
        desc.textContent = String(item.desc).slice(0, 180);
        li.appendChild(title);
        li.appendChild(meta);
        li.appendChild(desc);
      } else {
        li.appendChild(title);
        li.appendChild(meta);
      }
      return li;
    });
    appendFragment(dom.usomAddrList, rows);
  }

  if (payload?.ok) {
    const count = Number(payload.totalCount) || models.length;
    setUsomAddrStatus(t('usomAddrResultCount', { count }), false);
  } else if (payload?.error) {
    setUsomAddrStatus(t('usomAddrSearchFailed'), true);
  } else {
    setUsomAddrStatus('', false);
  }
}

export async function searchUsomAddressesUi(): Promise<void> {
  if (popupState.usomAddrLoading) {
    return;
  }
  const q = popupState.usomAddrQuery.trim();
  if (!q) {
    setUsomAddrStatus(t('usomAddrSearchRequired'), true);
    return;
  }
  popupState.usomAddrLoading = true;
  if (dom.btnUsomAddrSearch) {
    dom.btnUsomAddrSearch.disabled = true;
  }
  setUsomAddrStatus(t('usomAddrSearching'), false);
  try {
    const payload: UsomAddressSearchPayload = { q };
    if (popupState.usomAddrType) {
      payload.type = popupState.usomAddrType;
    }
    const res = await sendToBackground<UsomAddressSearchResponse>('SEARCH_USOM_ADDRESSES', payload);
    if (!res?.ok) {
      setUsomAddrStatus(t('usomAddrSearchFailed'), true);
      renderUsomAddresses({ ok: false, models: [], totalCount: 0, page: 0, pageCount: 0, error: res?.error });
      return;
    }
    renderUsomAddresses(res);
  } catch {
    setUsomAddrStatus(t('usomAddrSearchFailed'), true);
  } finally {
    popupState.usomAddrLoading = false;
    if (dom.btnUsomAddrSearch) {
      dom.btnUsomAddrSearch.disabled = false;
    }
  }
}
