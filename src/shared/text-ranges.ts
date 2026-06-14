// Sayfa veya panoya yapıştırılan metinden URL ile dosya hash IoC'lerini çıkarmak için paylaşımlı yardımcılar.

import { normalizeIocInput } from './core';

export interface TextRange {
  start: number;
  end: number;
  value: string;
  kind: 'url' | 'file';
  hashType?: 'md5' | 'sha1' | 'sha256';
}

export interface FileHashToken {
  value: string;
  hashType: 'md5' | 'sha1' | 'sha256';
}

const URL_TEXT_RE = /\b(?:https?:\/\/|hxxps?:\/\/|hxxp:\/\/)[^\s<>"')\]]+/gi;
const FILE_HASH_TEXT_RE =
  /(?<![a-fA-F0-9])([a-fA-F0-9]{64}|[a-fA-F0-9]{40}|[a-fA-F0-9]{32})(?![a-fA-F0-9])/g;

function trimUrlTrailingPunct(s: unknown): string {
  return String(s ?? '').replace(/[.,;:!?)\]}>]+$/, '');
}

// SOC analistlerinin defang veya kirli yapıştırdığı URL adayını harici tarama için temizler.
export function normalizeUrlCandidate(raw: unknown): string {
  let s = normalizeIocInput(String(raw ?? '').trim());
  s = trimUrlTrailingPunct(s);
  return s;
}

// Metnin gerçekten HTTP(S) URL'si olup olmadığını doğrular; yanlış pozitifleri eler.
export function isLikelyHttpUrl(raw: unknown): boolean {
  const u = normalizeUrlCandidate(raw);
  if (!u) {
    return false;
  }
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

// VirusTotal ve benzeri servislere gönderilecek URL'yi query/hash kırparak sadeleştirir.
export function prepareUrlForExternalScan(
  rawUrl: unknown,
  allowFullUrl?: boolean,
): string {
  const normalized = normalizeUrlCandidate(rawUrl);
  if (!normalized || !isLikelyHttpUrl(normalized)) {
    return normalized;
  }
  if (allowFullUrl === true) {
    return normalized;
  }
  try {
    const parsed = new URL(normalized);
    parsed.search = '';
    parsed.hash = '';
    return parsed.href;
  } catch {
    return normalized;
  }
}

// MD5, SHA1 veya SHA256 dosya hash formatını tanır; IoC türü ayrımı için kullanılır.
export function isFileHashToken(raw: unknown): FileHashToken | null {
  const v = String(raw ?? '').trim().toLowerCase();
  if (/^[a-f0-9]{32}$/.test(v)) {
    return { value: v, hashType: 'md5' };
  }
  if (/^[a-f0-9]{40}$/.test(v)) {
    return { value: v, hashType: 'sha1' };
  }
  if (/^[a-f0-9]{64}$/.test(v)) {
    return { value: v, hashType: 'sha256' };
  }
  return null;
}

// Aynı metin parçasında çakışan IoC aralıklarını önlemek için iki aralığın kesişimini kontrol eder.
export function rangesOverlap(
  a: { start: number; end: number },
  b: { start: number; end: number },
): boolean {
  return a.start < b.end && b.start < a.end;
}

// Yeni bulunan aralığın daha önce işaretlenmiş aralıklarla çakışıp çakışmadığını kontrol eder.
export function overlapsAny(
  range: { start: number; end: number },
  occupied: Array<{ start: number; end: number }>,
): boolean {
  for (let i = 0; i < occupied.length; i++) {
    if (rangesOverlap(range, occupied[i]!)) {
      return true;
    }
  }
  return false;
}

// Metin içindeki http(s) ve defang URL'leri çıkarır; içerik taraması ve otomatik seçim için.
export function findUrlsInText(text: unknown): TextRange[] {
  const src = String(text ?? '');
  const out: TextRange[] = [];
  const occupied: Array<{ start: number; end: number }> = [];
  URL_TEXT_RE.lastIndex = 0;
  let m: RegExpExecArray | null = null;
  while ((m = URL_TEXT_RE.exec(src))) {
    const raw = m[0];
    const start = m.index;
    const normalized = normalizeUrlCandidate(raw);
    if (!isLikelyHttpUrl(normalized)) {
      continue;
    }
    const range: TextRange = {
      start,
      end: start + raw.length,
      value: normalized,
      kind: 'url',
    };
    if (overlapsAny(range, occupied)) {
      continue;
    }
    occupied.push(range);
    out.push(range);
  }
  return out;
}

// Metin içindeki 32/40/64 karakterlik dosya hash'lerini bulur.
export function findFileHashesInText(text: unknown): TextRange[] {
  const src = String(text ?? '');
  const out: TextRange[] = [];
  FILE_HASH_TEXT_RE.lastIndex = 0;
  let m: RegExpExecArray | null = null;
  while ((m = FILE_HASH_TEXT_RE.exec(src))) {
    const token = m[1]!;
    const info = isFileHashToken(token);
    if (!info) {
      continue;
    }
    out.push({
      start: m.index,
      end: m.index + m[0].length,
      value: info.value,
      hashType: info.hashType,
      kind: 'file',
    });
  }
  return out;
}

// Uzun hash değerlerini özet ve panelde okunabilir kısaltılmış gösterim için kırpar.
export function shortenHash(hash: unknown, head?: number, tail?: number): string {
  const s = String(hash ?? '').trim();
  const h = Number(head) > 0 ? Number(head) : 10;
  const t = Number(tail) > 0 ? Number(tail) : 8;
  if (s.length <= h + t + 3) {
    return s;
  }
  return s.slice(0, h) + '…' + s.slice(-t);
}
