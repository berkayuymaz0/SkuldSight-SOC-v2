// Feed sekmeleri için ortak tarih biçimleme ve durum satırı yardımcıları.

import { uiLocale } from '@/i18n';
import { dom } from '@/ui/popup/state';

/** Ham tarih değerini epoch ms, saniye veya ISO metnine göre Date'e çevirir. */
function parseNewsDate(raw: unknown): Date | null {
  if (raw == null || raw === '') {
    return null;
  }
  if (raw instanceof Date) {
    return Number.isFinite(raw.getTime()) ? raw : null;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const d = new Date(raw);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  const text = String(raw).trim();
  if (!text) {
    return null;
  }
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    if (!Number.isFinite(n)) {
      return null;
    }
    const ms = text.length <= 10 ? n * 1000 : n;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d : null;
  }
  const d = new Date(text);
  return Number.isFinite(d.getTime()) ? d : null;
}

/** Haber tarihini locale-safe metne çevirir; geçersizse ham değeri döndürür. */
export function formatNewsDate(raw: unknown): string {
  const d = parseNewsDate(raw);
  if (!d) {
    return raw == null || raw === '' ? '' : String(raw);
  }
  return d.toLocaleString(uiLocale());
}

/** Kart üst satırı için YYYY-MM-DD kısa tarih. */
export function formatNewsDateShort(raw: unknown): string {
  const d = parseNewsDate(raw);
  if (!d) {
    return raw == null || raw === '' ? '' : String(raw);
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** "5 minutes ago" within the last 24 hours, else ''. A date without a time says nothing about hours. */
export function formatNewsDateRelative(raw: unknown, now = Date.now()): string {
  const text = String(raw ?? '').trim();
  const d = parseNewsDate(raw);
  if (!d || !/\d:\d{2}|^\d+$/.test(text)) {
    return '';
  }
  const minutes = Math.floor((now - d.getTime()) / 60_000);
  if (minutes < 0 || minutes >= 24 * 60) {
    return '';
  }
  const format = new Intl.RelativeTimeFormat(uiLocale(), { numeric: 'auto' });
  return minutes < 60 ? format.format(-minutes, 'minute') : format.format(-Math.floor(minutes / 60), 'hour');
}

/** Haber veya USOM durum satırını gösterir veya gizler. */
export function setStatusMessage(node: HTMLElement | null, message: string, isError: boolean): void {
  if (!node) {
    return;
  }
  node.hidden = !message;
  node.textContent = message || '';
  node.classList.toggle('is-error', isError);
}
/** Haber sekmesi yükleme/hata durum mesajını günceller. */
export function setNewsStatus(message: string, isError: boolean): void {
  setStatusMessage(dom.newsStatus, message, isError);
}
export { normalizeExternalHttpUrl } from '@/shared/safe-external-url';
