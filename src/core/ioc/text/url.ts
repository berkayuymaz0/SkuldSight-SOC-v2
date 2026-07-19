// URL aday normalizasyonu ve metin içi URL çıkarma.

import { applyPasteDefang } from '@/core/ioc/normalize';

import type { TextRange } from './hash';
import { overlapsAny } from './ranges';

const URL_TEXT_RE = /\b(?:https?:\/\/|hxxps?:\/\/|hxxp:\/\/)[^\s<>"')\]]+/gi;

function trimUrlTrailingPunct(s: unknown): string {
  return String(s ?? '').replace(/[.,;:!?)\]}>]+$/, '');
}

export function normalizeUrlCandidate(raw: unknown): string {
  let s = applyPasteDefang(String(raw ?? '').trim());
  s = trimUrlTrailingPunct(s);
  return s;
}

export function isLikelyHttpUrl(
  raw: unknown,
  opts?: { alreadyNormalized?: boolean },
): boolean {
  const u = opts?.alreadyNormalized
    ? String(raw ?? '').trim()
    : normalizeUrlCandidate(raw);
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
    if (!isLikelyHttpUrl(normalized, { alreadyNormalized: true })) {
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
