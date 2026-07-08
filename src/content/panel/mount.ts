// Sayfa içi IoC detay paneli — mount, konumlandırma ve önbellek.

import { shortenHash } from '@/content/content-utils';
import {
  INLINE_SCAN_CACHE_MAX,
  cs,
  type ContentIocKind,
  type ContentScanResult,
} from '@/content/state';

/** Panel başlığında gösterilecek IoC etiketini kısaltır (hash ve uzun URL'ler için). */
export function panelDisplayLabel(iocKind: ContentIocKind, value: string): string {
  const v = String(value || '');
  if (iocKind === 'file') {
    return shortenHash(v);
  }
  if (iocKind === 'url' && v.length > 56) {
    return v.slice(0, 48) + '…' + v.slice(-8);
  }
  return v;
}

/** Detay paneli DOM öğesini oluşturur veya mevcut olanı döndürür (sayfa köküne eklenir). */
export function ensureDomainPanel(): HTMLDivElement {
  if (cs.domainPanel) {
    return cs.domainPanel;
  }
  cs.domainPanel = document.createElement('div');
  cs.domainPanel.setAttribute('data-vt-domain-panel', '1');
  cs.domainPanel.className = 'vt-domain-panel';
  cs.domainPanel.setAttribute('data-vt-theme', cs.contentTheme);
  cs.domainPanel.hidden = true;
  document.documentElement.appendChild(cs.domainPanel);
  return cs.domainPanel;
}

/** Açık detay panelini gizler, içeriğini temizler ve son tarama sonucunu sıfırlar. */
export function hideDomainPanel(): void {
  if (!cs.domainPanel) {
    return;
  }
  cs.domainPanel.hidden = true;
  cs.domainPanel.innerHTML = '';
  cs.panelLastScanResult = null;
}

/** Sayfadaki tüm overlay IoC badge'lerini ve paneli kaldırır. */
export function clearDomainDecorations(): void {
  for (let i = 0; i < cs.iocHits.length; i++) {
    cs.iocHits[i]!.badge.remove();
  }
  cs.iocHits.length = 0;
  cs.inlineScanCache.clear();
  if (cs.overlayRoot) {
    cs.overlayRoot.remove();
    cs.overlayRoot = null;
  }
  if (cs.badgeSyncRafId !== null) {
    window.cancelAnimationFrame(cs.badgeSyncRafId);
    cs.badgeSyncRafId = null;
  }
  if (cs.scrollScanDebounceTimer !== null) {
    window.clearTimeout(cs.scrollScanDebounceTimer);
    cs.scrollScanDebounceTimer = null;
  }
  hideDomainPanel();
}

/** Detay panelini tıklanan badge'in yakınına konumlandırır; ekran kenarı taşmalarını düzeltir. */
export function positionPanelNear(el: Element): void {
  const panel = ensureDomainPanel();
  panel.hidden = false;
  const rect = el.getBoundingClientRect();
  const pad = 8;
  const width = 248;
  let left = rect.left;
  let top = rect.bottom + 6;
  if (left + width > window.innerWidth - pad) {
    left = window.innerWidth - width - pad;
  }
  if (left < pad) {
    left = pad;
  }
  if (top + 132 > window.innerHeight - pad) {
    top = rect.top - 138;
  }
  if (top < pad) {
    top = pad;
  }
  panel.style.left = left + 'px';
  panel.style.top = top + 'px';
}

/** Satır-içi tarama sonucunu LRU mantığıyla önbelleğe yazar; boyut limitini aşınca en eskiyi siler. */
export function inlineScanCacheSet(key: string, value: ContentScanResult): void {
  if (cs.inlineScanCache.has(key)) {
    cs.inlineScanCache.delete(key);
  }
  cs.inlineScanCache.set(key, value);
  while (cs.inlineScanCache.size > INLINE_SCAN_CACHE_MAX) {
    const oldest = cs.inlineScanCache.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    cs.inlineScanCache.delete(oldest);
  }
}
