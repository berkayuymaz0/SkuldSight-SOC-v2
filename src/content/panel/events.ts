// Sayfa içi IoC detay paneli — panoya kopyalama ve düğme olayları.

import { sendToBackground } from '@/content/send-to-background';
import { ct } from '@/content/page-ioc';
import { cs } from '@/content/state';

import { hideDomainPanel } from './mount';
import { buildPanelSummaryLine } from './render';
import { ensurePanelResizeHandle } from './resize';

/** Metni panoya kopyalar. Host sayfa DOM’una textarea basılmaz (IoC sızıntısı). */
export function copyTextToClipboard(text: string): Promise<void> {
  const value = String(text || '');
  if (!value.trim()) {
    return Promise.reject(new Error('empty'));
  }
  if (!navigator.clipboard?.writeText) {
    return Promise.reject(new Error('clipboard_unavailable'));
  }
  return navigator.clipboard.writeText(value);
}

const BUTTON_FLASH_MS = 1400;

function flashButtonLabel(btn: Element, label: string | null, flash: string): void {
  btn.textContent = flash;
  window.setTimeout(() => {
    btn.textContent = label;
  }, BUTTON_FLASH_MS);
}

/** Paneldeki kapat, özet kopyala ve SkuldSight'ta aç düğmelerine tıklama olaylarını bağlar (idempotent). */
export function attachPanelHandlers(domain: string): void {
  if (!cs.domainPanel) {
    return;
  }
  ensurePanelResizeHandle(cs.domainPanel, ct('panelResize'));
  const closeBtn = cs.domainPanel.querySelector('[data-vt-close="1"]');
  if (closeBtn && !closeBtn.hasAttribute('data-vt-bound')) {
    closeBtn.setAttribute('data-vt-bound', '1');
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideDomainPanel();
    });
  }
  const copyBtn = cs.domainPanel.querySelector('[data-vt-copy-summary="1"]');
  if (copyBtn && !copyBtn.hasAttribute('data-vt-bound')) {
    copyBtn.setAttribute('data-vt-bound', '1');
    copyBtn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      if (!cs.panelLastScanResult) {
        return;
      }
      const label = copyBtn.textContent;
      const summary = buildPanelSummaryLine(cs.panelLastScanResult, domain);
      if (!String(summary || '').trim()) {
        flashButtonLabel(copyBtn, label, ct('copySummaryEmpty'));
        return;
      }
      copyTextToClipboard(summary)
        .then(() => {
          flashButtonLabel(copyBtn, label, ct('copySummaryDone'));
        })
        .catch((err) => {
          console.error('[SkuldSight:content:clipboard]', err);
          flashButtonLabel(copyBtn, label, ct('copySummaryFailed'));
        });
    });
  }
  const openUiBtn = cs.domainPanel.querySelector('[data-vt-open-ui="1"]');
  if (openUiBtn && !openUiBtn.hasAttribute('data-vt-bound')) {
    openUiBtn.setAttribute('data-vt-bound', '1');
    openUiBtn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      const label = openUiBtn.textContent;
      void sendToBackground<{ ok?: boolean }>('OPEN_UI')
        .then((res) => {
          if (res?.ok) {
            return;
          }
          console.error('[SkuldSight:content:open-ui]', (res as { error?: string } | undefined)?.error ?? res);
          flashButtonLabel(openUiBtn, label, ct('panelOpenInSkuldSightFailed'));
        })
        .catch((err) => {
          console.error('[SkuldSight:content:open-ui]', err);
          flashButtonLabel(openUiBtn, label, ct('panelOpenInSkuldSightFailed'));
        });
    });
  }
}
