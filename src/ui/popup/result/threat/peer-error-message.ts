// Peer bag error → kullanıcı mesajı (Abuse / USOM ortak).

import { resolveErrorMessage, t } from '@/i18n';

export function peerErrorMessage(
  bag: Record<string, unknown> | undefined,
  opts?: {
    /** error string → i18n key (ör. not_configured → abuseNotConfigured) */
    specials?: Record<string, string>;
    /** Hiçbir alan yoksa veya yalnızca raw error yoksa fallback */
    fallbackKey?: string;
  },
): string {
  if (!bag) {
    return '';
  }
  if (opts?.specials && typeof bag.error === 'string') {
    const specialKey = opts.specials[bag.error];
    if (specialKey) {
      return t(specialKey);
    }
  }
  if (bag.errorKey && typeof bag.errorKey === 'string') {
    return resolveErrorMessage({
      errorKey: bag.errorKey,
      errorVars:
        bag.errorVars && typeof bag.errorVars === 'object'
          ? (bag.errorVars as Record<string, string | number>)
          : undefined,
      error: typeof bag.error === 'string' ? bag.error : undefined,
    });
  }
  if (bag.error) {
    return String(bag.error);
  }
  return opts?.fallbackKey ? t(opts.fallbackKey) : '';
}
