// Paylaşımlı metin yardımcıları — IoC extract core/ioc/text'te; buradan re-export.

export {
  findFileHashesInText,
  findUrlsInText,
  insertOccupiedSorted,
  isFileHashToken,
  isLikelyHttpUrl,
  normalizeUrlCandidate,
  overlapsAny,
  rangesOverlap,
  type FileHashToken,
  type TextRange,
} from '@/core/ioc/text';

import { isLikelyHttpUrl, normalizeUrlCandidate } from '@/core/ioc/text';

/** VirusTotal ve benzeri servislere gönderilecek URL'yi query/hash kırparak sadeleştirir. */
export function prepareUrlForExternalScan(
  rawUrl: unknown,
  allowFullUrl?: boolean,
): string {
  const normalized = normalizeUrlCandidate(rawUrl);
  if (!normalized || !isLikelyHttpUrl(normalized)) {
    return normalized;
  }
  try {
    const parsed = new URL(normalized);
    // Defense-in-depth: never forward userinfo credentials to external lookups.
    parsed.username = '';
    parsed.password = '';
    if (allowFullUrl !== true) {
      parsed.search = '';
      parsed.hash = '';
    }
    return parsed.href;
  } catch {
    return normalized;
  }
}

/** Uzun hash değerlerini özet ve panelde okunabilir kısaltılmış gösterim için kırpar. */
export function shortenHash(hash: unknown, head?: number, tail?: number): string {
  const s = String(hash ?? '').trim();
  const h = Number(head) > 0 ? Number(head) : 10;
  const t = Number(tail) > 0 ? Number(tail) : 8;
  if (s.length <= h + t + 3) {
    return s;
  }
  return s.slice(0, h) + '…' + s.slice(-t);
}
