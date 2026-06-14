// Sayfa içi IoC detay paneli — panoya kopyalama ve düğme olayları.

import { ct } from '@/content/page-ioc';
import { cs } from '@/content/state';

import { hideDomainPanel } from './mount';
import { buildPanelSummaryLine } from './render';

/** Metni panoya kopyalar; Clipboard API yoksa gizli textarea ile yedek yöntem kullanır. */
export function copyTextToClipboard(text: string): Promise<void> {
  const value = String(text || '');
  if (!value) {
    return Promise.reject(new Error('empty'));
  }
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(value);
  }
  return new Promise((resolve, reject) => {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      resolve();
    } catch (err) {
      reject(err);
    } finally {
      ta.remove();
    }
  });
}

/** Paneldeki kapat ve özet kopyala düğmelerine tıklama olaylarını bağlar. */
export function attachPanelHandlers(domain: string): void {
  if (!cs.domainPanel) {
    return;
  }
  const closeBtn = cs.domainPanel.querySelector('[data-vt-close="1"]');
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideDomainPanel();
    });
  }
  const copyBtn = cs.domainPanel.querySelector('[data-vt-copy-summary="1"]');
  if (copyBtn) {
    copyBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!cs.panelLastScanResult) {
        return;
      }
      const label = copyBtn.textContent;
      copyTextToClipboard(buildPanelSummaryLine(cs.panelLastScanResult, domain))
        .then(() => {
          copyBtn.textContent = ct('copySummaryDone');
          window.setTimeout(() => {
            copyBtn.textContent = label;
          }, 1400);
        })
        .catch((err) => {
          console.error('[SkuldSight:content:clipboard]', err);
          copyBtn.textContent = ct('domainBadgeScanFailed');
          window.setTimeout(() => {
            copyBtn.textContent = label;
          }, 1400);
        });
    });
  }
}
