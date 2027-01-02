// Chrome-free IoC metin yardımcıları (extract / validate).

export {
  rangesOverlap,
  overlapsAny,
  insertOccupiedSorted,
  type TextInterval,
} from './ranges';
export {
  isFileHashToken,
  findFileHashesInText,
  type FileHashToken,
  type TextRange,
} from './hash';
export { normalizeUrlCandidate, isLikelyHttpUrl, findUrlsInText } from './url';
