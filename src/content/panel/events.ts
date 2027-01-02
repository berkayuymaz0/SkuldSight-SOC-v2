// Sayfa içi IoC detay paneli — panoya kopyalama ve düğme olayları.

import { defangIoc } from '@/shared/page-ioc';
import { sendToBackground } from '@/content/send-to-background';
import { ct } from '@/content/page-ioc';
import { cs } from '@/content/state';

import { hideDomainPanel } from './mount';
import { announcePanel, buildPanelSummaryLine } from './render';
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

const flashing = new WeakMap<Element, { timer: number; content: Node[] }>();

/** Shows a short answer on the button. Pressing again extends it; the own label always returns. */
function flashButton(btn: Element, flash: string): void {
  const running = flashing.get(btn);
  if (running) {
    window.clearTimeout(running.timer);
  }
  const content = running?.content ?? Array.from(btn.childNodes);
  btn.replaceChildren(flash);
  const timer = window.setTimeout(() => {
    flashing.delete(btn);
    btn.replaceChildren(...content);
  }, BUTTON_FLASH_MS);
  flashing.set(btn, { timer, content });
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
  for (const btn of cs.domainPanel.querySelectorAll('[data-vt-copy-ioc]:not([data-vt-bound])')) {
    btn.setAttribute('data-vt-bound', '1');
    btn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      const safe = btn.getAttribute('data-vt-copy-ioc') === 'safe';
      const text = safe ? defangIoc(domain, cs.panelAnchorMark?.kind ?? '') : domain;
      copyTextToClipboard(text).then(
        () => {
          flashButton(btn, '✓');
          if (cs.domainPanel) announcePanel(cs.domainPanel, ct('copyIocDone', { value: text }));
        },
        (err) => {
          console.error('[SkuldSight:content:clipboard]', err);
          flashButton(btn, '!');
          if (cs.domainPanel) announcePanel(cs.domainPanel, ct('copySummaryFailed'));
        },
      );
    });
  }
  const copyBtn = cs.domainPanel.querySelector('[data-vt-copy-summary="1"]');
  if (copyBtn && !copyBtn.hasAttribute('data-vt-bound')) {
    copyBtn.setAttribute('data-vt-bound', '1');
    const answer = (key: string): void => {
      flashButton(copyBtn, ct(key));
      if (cs.domainPanel) announcePanel(cs.domainPanel, ct(key));
    };
    copyBtn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      if (!cs.panelLastScanResult) {
        return;
      }
      const summary = buildPanelSummaryLine(cs.panelLastScanResult, domain);
      if (!String(summary || '').trim()) {
        answer('copySummaryEmpty');
        return;
      }
      copyTextToClipboard(summary)
        .then(() => {
          answer('copySummaryDone');
        })
        .catch((err) => {
          console.error('[SkuldSight:content:clipboard]', err);
          answer('copySummaryFailed');
        });
    });
  }
  const retryBtn = cs.domainPanel.querySelector('[data-vt-retry="1"]');
  if (retryBtn && !retryBtn.hasAttribute('data-vt-bound')) {
    retryBtn.setAttribute('data-vt-bound', '1');
    retryBtn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      cs.panelRescan?.();
    });
  }
  const excludeBtn = cs.domainPanel.querySelector('[data-vt-exclude-site="1"]');
  if (excludeBtn && !excludeBtn.hasAttribute('data-vt-bound')) {
    excludeBtn.setAttribute('data-vt-bound', '1');
    let asked = false;
    excludeBtn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      if (!asked) {
        // The marks and this panel go away, so the way back is named first.
        asked = true;
        const text = ct('panelExcludeConfirm', { host: location.host });
        excludeBtn.textContent = text;
        if (cs.domainPanel) announcePanel(cs.domainPanel, text);
        return;
      }
      void sendToBackground<{ ok?: boolean }>('EXCLUDE_THIS_SITE').then(
        (res) => {
          if (!res?.ok) excludeBtn.textContent = ct('panelExcludeFailed');
        },
        () => {
          excludeBtn.textContent = ct('panelExcludeFailed');
        },
      );
    });
  }
  const openUiBtn = cs.domainPanel.querySelector('[data-vt-open-ui="1"]');
  if (openUiBtn && !openUiBtn.hasAttribute('data-vt-bound')) {
    openUiBtn.setAttribute('data-vt-bound', '1');
    openUiBtn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      const kind = cs.panelAnchorMark?.kind;
      const opened = kind === 'cve'
        ? sendToBackground<{ ok?: boolean }>('OPEN_VULN', { cve: domain })
        : sendToBackground<{ ok?: boolean }>(
          'OPEN_UI',
          kind ? { iocKind: kind, ioc: cs.panelLastScanResult?.ioc || domain } : undefined,
        );
      void opened
        .then((res) => {
          if (res?.ok) {
            return;
          }
          console.error('[SkuldSight:content:open-ui]', (res as { error?: string } | undefined)?.error ?? res);
          flashButton(openUiBtn, ct('panelOpenInSkuldSightFailed'));
        })
        .catch((err) => {
          console.error('[SkuldSight:content:open-ui]', err);
          flashButton(openUiBtn, ct('panelOpenInSkuldSightFailed'));
        });
    });
  }
}
