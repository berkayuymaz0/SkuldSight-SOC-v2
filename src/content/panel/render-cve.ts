// CVE kartının çizimi: seviye, ürün ve neden. Sunucu metni yalnız textContent ile yazılır.

import { pluralKey } from '@/i18n';
import { ct } from '@/content/page-ioc';
import { VULN_ERROR_KEYS, VULN_LEVEL_KEYS, type VulnCard } from '@/shared/vulns';

import { appendPanelHead, createRetryButton, el, openPanelFrame } from './render';

function openInExtension(): HTMLButtonElement {
  const button = el('button', 'vt-domain-panel-copy', ct('panelOpenInSkuldSight'));
  button.type = 'button';
  button.setAttribute('data-vt-open-ui', '1');
  return button;
}

/** "[.]" makes an address harmless; a CVE number needs no such copy. */
function appendHead(panel: HTMLElement, cve: string, state: string, tone = 'is-neutral'): void {
  openPanelFrame(panel, cve, state);
  appendPanelHead(panel, cve, state, tone);
  panel.querySelector('[data-vt-copy-ioc="safe"]')?.remove();
}

export function renderCveLoading(panel: HTMLElement, cve: string): void {
  appendHead(panel, cve, ct('vulnLoading'));
}

export function renderCveCard(panel: HTMLElement, card: VulnCard): void {
  const tone = card.level === 3 ? 'vt-panel-verdict is-malicious' : card.level === 2 ? 'vt-panel-verdict is-suspicious' : 'is-neutral';
  appendHead(panel, card.cve, `E${String(card.level)} ${ct(VULN_LEVEL_KEYS[card.level])}`, tone);
  const reason = card.otherSources
    ? ct(pluralKey('vulnReasonMore', card.otherSources), { reason: card.reason, count: card.otherSources })
    : card.reason;
  const lines = [['vt-cve-reason', reason], ['vt-cve-product', card.product], ['vt-cve-title', card.title]] as const;
  panel.append(...lines.filter(([, text]) => text).map(([className, text]) => el('p', className, text)));
  const actions = el('div', 'vt-domain-panel-actions');
  actions.append(openInExtension());
  panel.append(actions);
}

export function renderCveFailure(panel: HTMLElement, cve: string, code: keyof typeof VULN_ERROR_KEYS): void {
  const message = ct(VULN_ERROR_KEYS[code], { cve });
  appendHead(panel, cve, ct('domainBadgeScanFailed'));
  panel.append(el('div', 'vt-domain-panel-status is-error', message));
  if (code !== 'notFound') {
    const actions = el('div', 'vt-domain-panel-actions');
    actions.append(createRetryButton());
    panel.append(actions);
  }
}
