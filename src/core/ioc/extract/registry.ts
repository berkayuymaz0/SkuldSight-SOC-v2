// Varsayılan IoC extractor registry ve birleşik ön filtre.

import { domainExtractor } from './domain';
import { emailExtractor } from './email';
import { fileExtractor } from './file';
import { ipExtractor } from './ip';
import type { IocExtractor } from './types';
import { urlExtractor } from './url';

export const DEFAULT_EXTRACTORS: IocExtractor[] = [
  emailExtractor,
  urlExtractor,
  ipExtractor,
  domainExtractor,
  fileExtractor,
];

export const combinedPrefilterPattern = new RegExp(
  DEFAULT_EXTRACTORS.map((e) => e.prefilterPattern?.source)
    .filter(Boolean)
    .join('|'),
  'i',
);

/** Metin düğümünün IoC içerme ihtimali var mı diye hızlı ön filtre uygular. */
export function textMayContainIoc(text: string): boolean {
  return combinedPrefilterPattern.test(String(text || ''));
}
