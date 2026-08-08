// Email extractor — occupied only, badge üretilmez.

import { EMAIL_PREFILTER_RE, EMAIL_RE } from '@/core/ioc/patterns/domain';
import { isRegistrableDomain } from '@/core/ioc/validate/domain';
import type { ExtractContext, IocCandidate, IocExtractor } from './types';

/** True when `@` match sits in URL authority userinfo (`scheme://user:pass@host`). */
function isInsideUrlUserinfo(text: string, start: number): boolean {
  const before = text.slice(0, start);
  const scheme = before.lastIndexOf('://');
  if (scheme < 0) {
    return false;
  }
  const between = before.slice(scheme + 3);
  // Still in authority if no path/query/fragment/whitespace after scheme.
  return !/[\s/?#]/.test(between);
}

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
      if (isInsideUrlUserinfo(ctx.text, m.index)) {
        continue;
      }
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
