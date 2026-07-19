// URL doğrulama — classify ve extract için paylaşılan kurallar.

import { isLikelyHttpUrl } from '@/core/ioc/text';

export { isLikelyHttpUrl, normalizeUrlCandidate } from '@/core/ioc/text';

/** Tam satır HTTP(S) URL token'ı olup olmadığını doğrular. */
export function isUrlToken(raw: unknown): boolean {
  const s = String(raw ?? '').trim();
  if (!/^https?:\/\//i.test(s)) {
    return false;
  }
  return isLikelyHttpUrl(s);
}
