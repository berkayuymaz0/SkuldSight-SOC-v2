// Heimdal sekmesinin küçük DOM yardımcıları. Sunucudan gelen metin yalnız textContent ile yazılır.

import { t } from '@/i18n';
import { VULN_LEVEL_KEYS, type VulnLevel } from '@/shared/vulns';
import { applySafeExternalLink } from '@/ui/popup/helpers';

type Child = Node | string | null | false;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child): child is Node | string => child !== null && child !== false && child !== ''));
  return node;
}

export function button(className: string, label: string | Node, onClick: () => void): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** Plain text when the address is unusable. */
export function externalLink(className: string, label: string, href: string): HTMLElement {
  if (!href) return el('span', '', label);
  const node = el('a', className, label);
  applySafeExternalLink(node, href);
  return node;
}

/** Three steps, filled up to the level: the same ladder in every list, in the verdict and in the choices. */
export function ladder(level: VulnLevel): HTMLElement {
  const steps = el('span', 'vuln-ladder', el('i'), el('i'), el('i'));
  steps.dataset.level = String(level);
  steps.setAttribute('aria-hidden', 'true');
  return steps;
}

export function levelMark(level: VulnLevel): HTMLElement {
  const mark = el('span', 'vuln-level', ladder(level), `E${String(level)}`);
  mark.dataset.level = String(level);
  mark.title = t(VULN_LEVEL_KEYS[level]);
  return mark;
}
