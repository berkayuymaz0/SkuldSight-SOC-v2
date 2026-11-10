// Tek #scan-quota-hint satırı — tahmin + VT kalan.

import { t } from '@/i18n';
import { dom, isSidepanel } from '@/ui/popup/state';

let lastEstimateShort = '';
let lastEstimateFull = '';
let lastVtQuotaText = '';
let lastVtQuotaLow = false;

/** Textarea aria-describedby — yalnız görünür yardımcı id’ler. */
export function syncIocDescribedBy(): void {
  if (!dom.input) {
    return;
  }
  const ids: string[] = [];
  const hint = document.getElementById('scan-expanded-hint');
  if (hint && !hint.hidden) {
    ids.push('scan-expanded-hint');
  }
  if (dom.scanLineCount && !dom.scanLineCount.hidden) {
    ids.push('scan-line-count');
  }
  if (dom.scanQuotaHint && !dom.scanQuotaHint.hidden) {
    ids.push('scan-quota-hint');
  }
  if (ids.length) {
    dom.input.setAttribute('aria-describedby', ids.join(' '));
  } else {
    dom.input.removeAttribute('aria-describedby');
  }
}

export function paintCombinedQuotaHint(): void {
  if (!dom.scanQuotaHint) {
    return;
  }
  const estimate = isSidepanel() ? lastEstimateShort || lastEstimateFull : lastEstimateFull || lastEstimateShort;
  const parts: string[] = [];
  if (estimate) {
    parts.push(estimate);
  }
  if (lastVtQuotaText) {
    parts.push(lastVtQuotaText);
  }
  if (!parts.length) {
    dom.scanQuotaHint.hidden = true;
    dom.scanQuotaHint.textContent = '';
    dom.scanQuotaHint.classList.remove('is-quota-low');
    dom.scanQuotaHint.removeAttribute('title');
    syncIocDescribedBy();
    return;
  }
  dom.scanQuotaHint.textContent = parts.join(' · ');
  dom.scanQuotaHint.hidden = false;
  dom.scanQuotaHint.classList.toggle('is-quota-low', lastVtQuotaLow);
  const titleParts: string[] = [];
  if (lastEstimateFull) titleParts.push(lastEstimateFull);
  if (lastVtQuotaText) titleParts.push(lastVtQuotaText);
  if (lastVtQuotaLow) {
    titleParts.push(t('vtQuotaLowWarning'));
  }
  if (isSidepanel() || lastVtQuotaLow) {
    dom.scanQuotaHint.title = titleParts.join(' · ');
  } else {
    dom.scanQuotaHint.removeAttribute('title');
  }
  syncIocDescribedBy();
}

export function setScanEstimateHint(full: string, short: string): void {
  lastEstimateFull = full;
  lastEstimateShort = short;
  paintCombinedQuotaHint();
}

export function clearScanEstimateHint(): void {
  lastEstimateFull = '';
  lastEstimateShort = '';
  paintCombinedQuotaHint();
}

export function setVtQuotaHintParts(parts: string[], lowDaily: boolean): void {
  lastVtQuotaText = parts.filter(Boolean).join(' · ');
  lastVtQuotaLow = lowDaily && !!lastVtQuotaText;
  paintCombinedQuotaHint();
}

export function clearVtQuotaHintParts(): void {
  lastVtQuotaText = '';
  lastVtQuotaLow = false;
  paintCombinedQuotaHint();
}
