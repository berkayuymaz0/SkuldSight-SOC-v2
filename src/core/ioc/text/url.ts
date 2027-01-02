// URL aday normalizasyonu ve metin içi URL çıkarma.

import { applyPasteDefang } from '@/core/ioc/normalize';
import { isRegistrableDomain } from '@/core/ioc/validate/domain';
import { isIpToken, isPublicRoutableIp } from '@/core/ioc/validate/ip';

import type { TextRange } from './hash';
import { insertOccupiedSorted, overlapsAny } from './ranges';

// A comma or semicolon followed by a new scheme starts the next URL (`https://a/x,https://b/y`).
// `)` is allowed inside (Wikipedia `Foo_(bar)`); an unbalanced trailing `)` is trimmed below.
const URL_TEXT_RE = /\b(?:https?:\/\/|hxxps?:\/\/|hxxp:\/\/)(?:(?![,;]h(?:tt|xx)ps?:\/\/)[^\s<>"'\]])+/gi;

function countChar(s: string, ch: string): number {
  let n = 0;
  for (const c of s) {
    if (c === ch) n++;
  }
  return n;
}

/**
 * Strip sentence punctuation after a URL. A closing `)` is kept when it
 * balances an opening `(` inside the URL — `(see https://x/a)` loses it,
 * `https://x/Foo_(bar)` keeps it.
 */
function trimUrlTrailingPunct(s: unknown): string {
  let out = String(s ?? '');
  for (;;) {
    const next = out.replace(/[.,;:!?\]}>]+$/, '');
    if (next.endsWith(')') && countChar(next, ')') > countChar(next, '(')) {
      out = next.slice(0, -1);
      continue;
    }
    if (next === out) {
      return out;
    }
    out = next;
  }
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
 * URL parsers treat leading-zero / hex IPv4 octets as octal/hex (`010.0.0.1` → `8.0.0.1`).
 * Reject those literals as misleading before trusting the decimalized hostname.
 */
function hasNonDecimalIpv4HostLiteral(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '');
  const parts = h.split('.');
  if (parts.length !== 4) {
    return false;
  }
  return parts.every((p) => /^[0-9a-fxX]+$/.test(p)) &&
    parts.some((p) => /^0x/i.test(p) || /^0\d/.test(p));
}

/** Raw authority host from an http(s) URL string (before URL decimalization). */
function extractRawHttpUrlHost(href: string): string | null {
  const m = /^https?:\/\/(?:[^/?#]*@)?(\[[^\]]+\]|[^:/?#]+)/i.exec(href);
  return m?.[1] ?? null;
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
    const rawHost = extractRawHttpUrlHost(u);
    if (rawHost && hasNonDecimalIpv4HostLiteral(rawHost)) {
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
    insertOccupiedSorted(occupied, range);
    out.push(range);
  }
  return out;
}
