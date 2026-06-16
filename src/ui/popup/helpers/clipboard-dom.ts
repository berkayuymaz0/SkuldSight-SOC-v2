// Clipboard, toast ve temel DOM yardımcıları.

import { showUiToast } from '@/shared/ui-toast';
import { dom } from '@/ui/popup/state';

// Bir DOM öğesinin tüm alt içeriğini temizler.
export function clearElement(el: HTMLElement | null): void {
  el?.replaceChildren();
}

// Birden fazla düğümü DocumentFragment ile tek seferde ebeveyne ekler.
export function appendFragment(parent: HTMLElement | null, children: Node[]): void {
  if (!parent) {
    return;
  }
  const frag = document.createDocumentFragment();
  children.forEach((child) => frag.appendChild(child));
  parent.appendChild(frag);
}

// Harici bağlantılara güvenli target ve rel nitelikleri uygular.
export function applySafeExternalLink(anchor: HTMLAnchorElement | null, href: string): void {
  if (!anchor) {
    return;
  }
  anchor.href = href || '#';
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
}

// Dizi değerlerini virgülle birleştirir; boşsa yedek metin kullanır.
export function safeJoinValues(values: unknown[], fallback: string): string {
  const list = Array.isArray(values)
    ? values
        .map((x) => String(x || '').trim())
        .filter(Boolean)
    : [];
  return list.length ? list.join(', ') : fallback;
}

// Kısa süreli panoya kopyalandı bildirimini gösterir.
export function showCopyToast(message: string): void {
  showUiToast({
    message,
    element: dom.copyToast,
    inline: true,
  });
}

// Metni panoya kopyalar; Clipboard API yoksa yedek yöntem kullanır.
export function copyToClipboard(text: string): Promise<void> {
  const val = String(text || '');
  const fallbackCopy = (): Promise<void> =>
    new Promise((resolve, reject) => {
      try {
        if (!document.body) {
          reject(new Error('copy_failed'));
          return;
        }
        const ta = document.createElement('textarea');
        ta.value = val;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) {
          reject(new Error('copy_failed'));
          return;
        }
        resolve();
      } catch (err) {
        reject(err);
      }
    });

  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(val).catch(() => fallbackCopy());
  }
  return fallbackCopy();
}
