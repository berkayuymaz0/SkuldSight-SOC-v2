// USOM zararlı bağlantılar tehdit paneli — listeleme durumu ve eşleşme detayları.

import { t } from '@/i18n';
import {
  USOM_ADDRESS_PORTAL_URL,
  usomAddressDetailUrl,
} from '@/shared/feeds/usom-address';

import { dom } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

import { applySafeExternalLink, clearElement } from '@/ui/popup/ui-helpers';

import { setProviderPill } from './render-abuse';

const USOM_APPLICABLE_KINDS = new Set(['ip', 'domain', 'url']);

export function isUsomApplicablePayload(payload: ScanResultPayload | null): boolean {
  return !!(payload && USOM_APPLICABLE_KINDS.has(String(payload.iocKind || '')));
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

function sanitizeUsomUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'siberguvenlik.gov.tr') {
      return '';
    }
    if (!parsed.pathname.startsWith('/zararli-baglantilar')) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

export function syncUsomCardVisibility(payload: ScanResultPayload | null): void {
  const show = isUsomApplicablePayload(payload);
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
  if (!isUsomApplicablePayload(payload)) {
    dom.resultUsomInlineSummary.textContent = '';
    setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, '');
    return;
  }
  const usom = payload.usom;
  if (!usom) {
    dom.resultUsomInlineSummary.textContent = t('usomChecking');
    setUsomInlineSummaryLevel(dom.resultUsomInlineSummary, '');
    return;
  }
  if (usom.ok !== true) {
    dom.resultUsomInlineSummary.textContent = t('usomLookupFailed');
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
  if (!isUsomApplicablePayload(payload)) {
    syncUsomCardVisibility(payload);
    return;
  }

  const usom = payload.usom;
  if (usom?.ok === true) {
    if (usom.listed === true) {
      setProviderPill(dom.resultUsomPill, t('usomListedShort'), 'malicious');
    } else {
      setProviderPill(dom.resultUsomPill, t('usomNotListedShort'), 'clean');
    }
  } else {
    setProviderPill(dom.resultUsomPill, '', '');
  }

  if (!usom) {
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

  if (usom.ok !== true) {
    const err = document.createElement('p');
    err.className = 'result-usom-note is-error';
    err.textContent = t('usomLookupFailed');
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

  const matchId = match?.id != null ? Number(match.id) : 0;
  const detailUrl = matchId > 0 ? usomAddressDetailUrl(matchId) : '';
  const linkHref = sanitizeUsomUrl(detailUrl || USOM_ADDRESS_PORTAL_URL);
  if (linkHref) {
    const foot = document.createElement('div');
    foot.className = 'result-usom-foot';
    const link = document.createElement('a');
    link.className = 'result-usom-link';
    applySafeExternalLink(link, linkHref);
    link.textContent = detailUrl ? t('usomOpenRecord') : t('usomOpenPortal');
    foot.appendChild(link);
    dom.resultUsomBlock.appendChild(foot);
  }
}
