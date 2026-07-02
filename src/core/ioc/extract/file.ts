// File hash extractor — md5/sha1/sha256.

import { findFileHashesInText } from '@/shared/text-ranges';
import type { ExtractContext, IocCandidate, IocExtractor } from './types';

const FILE_PREFILTER_RE = /[a-fA-F0-9]{32,64}/;

export const fileExtractor: IocExtractor<'file'> = {
  kind: 'file',
  priority: 50,
  scannable: true,
  prefilterPattern: FILE_PREFILTER_RE,

  findCandidates(ctx: ExtractContext): IocCandidate[] {
    return findFileHashesInText(ctx.text).map((h) => ({
      start: h.start,
      end: h.end,
      value: h.value,
    }));
  },

  validate(): boolean {
    return true;
  },
};
