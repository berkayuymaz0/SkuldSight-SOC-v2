// URL extractor — http(s) ve defang URL adayları.

import { findUrlsInText } from '@/shared/text-ranges';
import { isLikelyHttpUrl } from '@/core/ioc/validate/url';
import type { ExtractContext, IocCandidate, IocExtractor } from './types';

const URL_PREFILTER_RE = /https?:\/\/|hxxps?:\/\/|hxxp:\/\//i;

export const urlExtractor: IocExtractor<'url'> = {
  kind: 'url',
  priority: 20,
  scannable: true,
  prefilterPattern: URL_PREFILTER_RE,

  findCandidates(ctx: ExtractContext): IocCandidate[] {
    return findUrlsInText(ctx.text).map((u) => ({
      start: u.start,
      end: u.end,
      value: u.value,
    }));
  },

  validate(candidate: IocCandidate): boolean {
    return isLikelyHttpUrl(candidate.value);
  },
};
