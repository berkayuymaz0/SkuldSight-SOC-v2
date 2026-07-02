// Email extractor — occupied only, badge üretilmez.

import { EMAIL_PREFILTER_RE, EMAIL_RE } from '@/core/ioc/patterns/domain';
import { isRegistrableDomain } from '@/core/ioc/validate/domain';
import type { ExtractContext, IocCandidate, IocExtractor } from './types';

export const emailExtractor: IocExtractor<'email'> = {
  kind: 'email',
  priority: 10,
  scannable: false,
  prefilterPattern: EMAIL_PREFILTER_RE,

  findCandidates(ctx: ExtractContext): IocCandidate[] {
    const out: IocCandidate[] = [];
    EMAIL_RE.lastIndex = 0;
    let m: RegExpExecArray | null = null;
    while ((m = EMAIL_RE.exec(ctx.text))) {
      out.push({
        start: m.index,
        end: m.index + m[0].length,
        value: m[0],
      });
    }
    return out;
  },

  validate(candidate: IocCandidate): boolean {
    const at = candidate.value.lastIndexOf('@');
    if (at <= 0) {
      return false;
    }
    return isRegistrableDomain(candidate.value.slice(at + 1));
  },
};
