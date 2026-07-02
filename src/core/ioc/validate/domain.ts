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
  const parsed = parse(h, { allowPrivateDomains: true });
  if (!parsed.domain) {
    return false;
  }
  return parsed.isIcann === true || parsed.isPrivate === true;
}

const DOMAIN_TOKEN_RE =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;

/** Tam satır domain token'ı olup olmadığını doğrular (PSL dahil). */
export function isDomainToken(raw: unknown): boolean {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 253 || /\s/.test(s)) {
    return false;
  }
  if (!DOMAIN_TOKEN_RE.test(s)) {
    return false;
  }
  return isRegistrableDomain(s.toLowerCase());
}
