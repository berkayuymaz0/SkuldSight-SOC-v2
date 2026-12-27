// PSL tabanlı domain doğrulama — sayfa extract ve classify için paylaşılan kurallar.

import { parse } from 'tldts';

/** Hostname'in kayıtlı bir domain (PSL) olup olmadığını doğrular. */
export function isRegistrableDomain(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (!h || h === 'localhost' || h.length > 253) {
    return false;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) {
    return false;
  }
  // ICANN suffixes only: with private ones, `duckdns.org` or `ngrok.io` would count as a
  // bare suffix and be refused although they are ordinary registered domains.
  const parsed = parse(h, { allowPrivateDomains: false });
  return !!parsed.domain && parsed.isIcann === true;
}

/**
 * True for a domain registered directly under an ICANN suffix (`bbc.co.uk`, `github.io`),
 * false for anything below one (`www.bbc.co.uk`, `user.github.io`).
 */
export function isIcannApexDomain(host: string): boolean {
  const h = host.trim().toLowerCase();
  return !!h && parse(h, { allowPrivateDomains: false }).domain === h;
}

/** `docs.google.com` → `google.com`; '' when the host has no registered ICANN domain. */
export function registrableDomain(host: string): string {
  const parsed = parse(host.trim().toLowerCase(), { allowPrivateDomains: false });
  return parsed.isIcann === true ? (parsed.domain ?? '') : '';
}

// TLD: ASCII letters or an IDN A-label (`xn--p1ai` = .рф).
const DOMAIN_TOKEN_RE =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+(?:[a-zA-Z]{2,63}|xn--[a-zA-Z0-9-]{1,59})$/;

/**
 * Unicode (IDN) hostname → punycode A-label form; ASCII input is lowercased.
 * Returns '' when the input is not a valid hostname.
 */
export function toAsciiDomain(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || /[\s/?#@:[\]]/.test(s)) {
    return '';
  }
  if (/^[\x00-\x7f]*$/.test(s)) {
    return s.toLowerCase();
  }
  try {
    return new URL(`http://${s}`).hostname;
  } catch {
    return '';
  }
}

/** Tam satır domain token'ı olup olmadığını doğrular (PSL dahil, IDN destekli). */
export function isDomainToken(raw: unknown): boolean {
  const s = toAsciiDomain(raw);
  if (!s || s.length > 253) {
    return false;
  }
  if (!DOMAIN_TOKEN_RE.test(s)) {
    return false;
  }
  return isRegistrableDomain(s);
}
