// Kullanıcı girdisini IoC türüne (IP, domain, URL, hash) ayırır; özel/rezerve IP'leri dış taramaya kapatır.

import { isDomainToken, toAsciiDomain } from '@/core/ioc/validate/domain';
import { isFileToken } from '@/core/ioc/validate/file';
import {
  assertPublicRoutableIp,
  canonicalIp,
  isIpToken,
  isIpv6,
  isPublicRoutableIp,
  PrivateIpError,
} from '@/core/ioc/validate/ip';
import { isUrlToken, normalizeUrlCandidate } from '@/core/ioc/validate/url';

export type IocKind = 'ip' | 'domain' | 'url' | 'file' | 'unknown';
export type HashType = 'md5' | 'sha1' | 'sha256';

export interface DetectedIoc {
  kind: IocKind;
  value: string;
  reason?: string;
  hashType?: HashType;
}

export {
  assertPublicRoutableIp,
  canonicalIp,
  isIpv6,
  isPublicRoutableIp,
  PrivateIpError,
};

/** Ham metni URL, IP, dosya hash'i veya domain olarak sınıflandırır. */
export function detectIoc(raw: unknown): DetectedIoc {
  const s = String(raw ?? '').trim();
  if (!s) {
    return { kind: 'unknown', value: s, reason: 'empty' };
  }

  if (/^https?:\/\//i.test(s)) {
    if (isUrlToken(s)) {
      return { kind: 'url', value: normalizeUrlCandidate(s) };
    }
    return { kind: 'unknown', value: s, reason: 'invalid-url' };
  }

  const ip = isIpToken(s);
  if (ip) {
    return { kind: 'ip', value: ip.value };
  }

  const file = isFileToken(s);
  if (file) {
    return { kind: 'file', value: file.value, hashType: file.hashType };
  }

  if (isDomainToken(s)) {
    // Providers index IDNs by their punycode form.
    return { kind: 'domain', value: toAsciiDomain(s) };
  }

  return { kind: 'unknown', value: s, reason: 'no-match' };
}
