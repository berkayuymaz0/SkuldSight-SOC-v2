// USOM zararlı bağlantılar tehdit paneli — listeleme durumu ve eşleşme detayları.

import { t } from '@/i18n';

import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

import { clearElement } from '@/ui/popup/helpers';
import { shouldShowPeerCard } from '@/shared/scan/presentation';
import { isPeerPending, peerSlotStatus } from '@/shared/scan/peer-status';
import { peerHasRenderableData, resolveUsomDetail } from '@/shared/scan/peer-slot-read';

import { setProviderPill } from './render-abuse';

const USOM_APPLICABLE_KINDS = new Set(['ip', 'domain', 'url']);

export function isUsomApplicablePayload(payload: ScanResultPayload | null): boolean {
  return !!(payload && USOM_APPLICABLE_KINDS.has(String(payload.iocKind || '')));
}

/** Kart gösterilsin mi — disabled/skipped veya veri yok + Phase B yok → gizle. */
export function shouldShowUsomCard(payload: ScanResultPayload | null): boolean {
  if (!isUsomApplicablePayload(payload) || !payload) {
    return false;
  }
  return shouldShowPeerCard({
    status: peerSlotStatus(payload, 'usom'),
    hasData: peerHasRenderableData(payload, 'usom'),
    isPendingPeer: isPeerPending(payload, 'usom'),
  });
}

function usomListedDisplayClass(listed: boolean): string {
  return listed ? 'malicious' : 'clean';
}

function setUsomInlineSummaryLevel(el: HTMLElement, level: 'malicious' | 'clean' | ''): void {
  el.classList.remove('is-malicious', 'is-clean');
  if (level) {
    el.classList.add(`is-${level}`);
  }
}

export function usomErrorMessage(usom: Record<string, unknown> | undefined): string {
  if (!usom) {
    return '';
  }
  if (usom.errorKey && typeof usom.errorKey === 'string') {
    const vars =
      usom.errorVars && typeof usom.errorVars === 'object'
        ? (usom.errorVars as Record<string, string | number>)
        : undefined;
    const msg = t(usom.errorKey, vars);
    if (msg !== usom.errorKey) {
      return msg;
    }
  }
  if (usom.error) {
    return String(usom.error);
  }
  return t('usomLookupFailed');
}

export function syncUsomCardVisibility(payload: ScanResultPayload | null): void {
  const show = shouldShowUsomCard(payload);
  if (dom.resultUsomCard) {
    dom.resultUsomCard.hidden = !show;
    if (show) {
      dom.resultUsomCard.removeAttribute('aria-hidden');
    } else {
      dom.resultUsomCard.setAttribute('aria-hidden', 'true');
    }
  }
  if (!show) {
    clearElement(dom.resultUsomBlock);
    setProviderPill(dom.resultUsomPill, '', '');
    if (dom.resultUsomInlineSummary) {
      dom.resultUsomInlineSummary.textContent = '';
      setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, '');
    }
  }
}

export function updateUsomInlineSummary(payload: ScanResultPayload): void {
  if (!dom.resultUsomInlineSummary) {
    return;
  }
  if (!shouldShowUsomCard(payload)) {
    dom.resultUsomInlineSummary.textContent = '';
    setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, '');
    return;
  }
  // Prefer checking UI while peer is pending — never surface a stale timeout/error mid-stream.
  if (isPeerPending(payload, 'usom')) {
    dom.resultUsomInlineSummary.textContent = t('usomChecking');
    setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, '');
    return;
  }
  const usom = resolveUsomDetail(payload);
  if (!usom) {
    dom.resultUsomInlineSummary.textContent = '';
    setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, '');
    return;
  }
  if (usom.ok !== true) {
    dom.resultUsomInlineSummary.textContent = usomErrorMessage(usom as Record<string, unknown>);
    setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, '');
    return;
  }
  if (usom.listed === true) {
    dom.resultUsomInlineSummary.textContent = t('usomListedShort');
    setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, 'malicious');
    return;
  }
  dom.resultUsomInlineSummary.textContent = t('usomNotListedShort');
  setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, 'clean');
}

function appendUsomDetailRow(parent: HTMLElement, label: string, value: string): void {
  if (!value) {
    return;
  }
  const row = document.createElement('div');
  row.className = 'usom-detail-row';
  const lab = document.createElement('span');
  lab.className = 'usom-detail-label';
  lab.textContent = label;
  const val = document.createElement('span');
  val.className = 'usom-detail-value';
  val.textContent = value;
  row.appendChild(lab);
  row.appendChild(val);
  parent.appendChild(row);
}

export function renderUsomBlock(payload: ScanResultPayload): void {
  if (!dom.resultUsomBlock) {
    return;
  }
  clearElement(dom.resultUsomBlock);
  if (!shouldShowUsomCard(payload)) {
    syncUsomCardVisibility(payload);
    return;
  }

  // Kapalı özet inline’da; pill tekrarı yok.
  setProviderPill(dom.resultUsomPill, '', '');

  if (isPeerPending(payload, 'usom')) {
    const loading = document.createElement('div');
    loading.className = 'result-usom-loading';
    const spinner = document.createElement('span');
    spinner.className = 'result-usom-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'result-usom-loading-label';
    label.textContent = t('usomChecking');
    loading.appendChild(spinner);
    loading.appendChild(label);
    dom.resultUsomBlock.appendChild(loading);
    return;
  }

  const usom = resolveUsomDetail(payload);

  if (!usom) {
    return;
  }

  if (usom.ok !== true) {
    const err = document.createElement('p');
    err.className = 'result-usom-note is-error';
    err.textContent = usomErrorMessage(usom as Record<string, unknown>);
    dom.resultUsomBlock.appendChild(err);
    return;
  }

  const status = document.createElement('p');
  status.className = `result-usom-status is-${usomListedDisplayClass(usom.listed === true)}`;
  status.textContent = usom.listed === true ? t('usomListed') : t('usomNotListed');
  dom.resultUsomBlock.appendChild(status);

  const match = usom.match as Record<string, unknown> | undefined;
  if (match) {
    const grid = document.createElement('div');
    grid.className = 'usom-detail-grid';
    appendUsomDetailRow(grid, t('usomFieldUrl'), String(match.url || ''));
    appendUsomDetailRow(grid, t('usomFieldType'), String(match.type || ''));
    appendUsomDetailRow(grid, t('usomFieldSource'), String(match.source || ''));
    if (match.criticality_level != null) {
      appendUsomDetailRow(grid, t('usomFieldCriticality'), String(match.criticality_level));
    }
    appendUsomDetailRow(grid, t('usomFieldDate'), String(match.date || '').slice(0, 16));
    if (match.desc) {
      appendUsomDetailRow(grid, t('usomFieldDesc'), String(match.desc).slice(0, 240));
    }
    dom.resultUsomBlock.appendChild(grid);
  } else if (usom.listed !== true) {
    const note = document.createElement('p');
    note.className = 'result-usom-note';
    note.textContent = t('usomNotListedHint');
    dom.resultUsomBlock.appendChild(note);
  }
  // Dış kayıt/portal linki yalnızca action bar’da (peer-footer).
}
