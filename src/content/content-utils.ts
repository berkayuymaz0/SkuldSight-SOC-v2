// Content script için ortak metin/IoC yardımcılarının yeniden dışa aktarımı.

export { shortenHash } from '@/shared/text-ranges';

export { payloadToBadgeRisk } from '@/shared/ioc';

/** Aynı IoC için satır-içi tarama önbellek anahtarı. */
export function inlineCacheKey(kind: string, value: string): string {
  const raw = String(value || '');
  // URL paths and queries are case-sensitive; domains and hashes are not.
  return 'vt:scan:' + String(kind || '') + ':' + (kind === 'url' ? raw : raw.toLowerCase());
}
