// Content script için ortak metin/IoC yardımcılarının yeniden dışa aktarımı.

/** Metin içinde URL, hash ve çakışma kontrolü — paylaşılan text-ranges modülünden. */
export {
  findUrlsInText,
  findFileHashesInText,
  overlapsAny,
  shortenHash,
} from '@/shared/text-ranges';

export { payloadToBadgeRisk } from '@/shared/ioc';

export { buildSummaryLine } from '@/shared/summary';
