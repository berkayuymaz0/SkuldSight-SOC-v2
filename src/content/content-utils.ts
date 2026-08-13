// Content script için ortak metin/IoC yardımcılarının yeniden dışa aktarımı.

export { shortenHash } from '@/shared/text-ranges';

export { payloadToBadgeRisk } from '@/shared/ioc';

/** Aynı IoC için satır-içi tarama önbellek anahtarı. */
export function inlineCacheKey(kind: string, value: string): string {
  return 'vt:scan:' + String(kind || '') + ':' + String(value || '').toLowerCase();
}
