// Domain extractor — PSL doğrulama ve email bağlam filtreleri.

import { DOMAIN_PREFILTER_RE, DOMAIN_TEXT_RE } from '@/core/ioc/patterns/domain';
import { isRegistrableDomain } from '@/core/ioc/validate/domain';
import type { ExtractContext, IocCandidate, IocExtractor } from './types';

export const domainExtractor: IocExtractor<'domain'> = {
  kind: 'domain',
  priority: 40,
  scannable: true,
  prefilterPattern: DOMAIN_PREFILTER_RE,

  findCandidates(ctx: ExtractContext): IocCandidate[] {
    const out: IocCandidate[] = [];
    DOMAIN_TEXT_RE.lastIndex = 0;
    let m: RegExpExecArray | null = null;
    while ((m = DOMAIN_TEXT_RE.exec(ctx.text))) {
      const full = m[0];
      out.push({
        start: m.index,
        end: m.index + full.length,
        value: full.toLowerCase(),
        display: full,
      });
    }
    return out;
  },

  validate(candidate: IocCandidate, ctx: ExtractContext): boolean {
    const beforeCh = candidate.start > 0 ? ctx.original[candidate.start - 1] : '';
    const afterCh = candidate.end < ctx.original.length ? ctx.original[candidate.end] : '';
    if (beforeCh === '@' || afterCh === '@') {
      return false;
    }
    return isRegistrableDomain(candidate.value);
  },
};
