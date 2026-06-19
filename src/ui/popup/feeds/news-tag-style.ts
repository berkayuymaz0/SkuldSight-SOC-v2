// Popup haber kartı kaynak rozeti renkleri (DOM uygulaması).

import { newsSourceTagHue } from '@/shared/news-tag-hue';

/** Kaynak rozeti elementine sınıf ve renk değişkenlerini uygular. */
export function applyNewsSourceTagStyle(el: HTMLElement, sourceName: string): void {
  el.className = 'news-item-source';
  el.style.setProperty('--news-tag-h', String(newsSourceTagHue(sourceName)));
}
