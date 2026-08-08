// URL aday normalizasyonu ve metin içi URL çıkarma.

import { applyPasteDefang } from '@/core/ioc/normalize';
import { isRegistrableDomain } from '@/core/ioc/validate/domain';
import { isIpToken, isPublicRoutableIp } from '@/core/ioc/validate/ip';

import type { TextRange } from './hash';
import { overlapsAny } from './ranges';

const URL_TEXT_RE = /\b(?:https?:\/\/|hxxps?:\/\/|hxxp:\/\/)[^\s<>"')\]]+/gi;

function trimUrlTrailingPunct(s: unknown): string {
  return String(s ?? '').replace(/[.,;:!?)\]}>]+$/, '');
}

/** Strip URL userinfo so credentials never become scannable IoC values. */
function stripUrlUserinfo(href: string): string {
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return href;
    }
    if (!parsed.username && !parsed.password) {
      return href;
    }
    parsed.username = '';
    parsed.password = '';
    return parsed.href;
  } catch {
    return href;
  }
}

export function normalizeUrlCandidate(raw: unknown): string {
  let s = applyPasteDefang(String(raw ?? '').trim());
  s = trimUrlTrailingPunct(s);
  return stripUrlUserinfo(s);
}

/**
 * Reject private/loopback/link-local IP hosts, single-label hosts, and `.local`
 * (aligned with bare-IP public guard + registrable domain for names).
 */
function isScannableHttpUrlHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host === 'local' || host.endsWith('.local')) {
    return false;
  }
  if (isIpToken(host)) {
    return isPublicRoutableIp(host);
  }
  return isRegistrableDomain(host);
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
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return isScannableHttpUrlHost(parsed.hostname);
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
    // Prefer trimmed span so trailing punct is not highlighted.
    const punctTrimmedRaw = trimUrlTrailingPunct(raw);
    const range: TextRange = {
      start,
      end: start + punctTrimmedRaw.length,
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
