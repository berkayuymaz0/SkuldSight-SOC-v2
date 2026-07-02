// IP extractor — public routable IPv4/IPv6.

import { isPublicRoutableIp } from '@/core/ioc/validate/ip';
import { COMBINED_IP_RE, IP_PREFILTER_RE } from '@/core/ioc/patterns/ip';
import type { ExtractContext, IocCandidate, IocExtractor } from './types';

export const ipExtractor: IocExtractor<'ip'> = {
  kind: 'ip',
  priority: 30,
  scannable: true,
  prefilterPattern: IP_PREFILTER_RE,

  findCandidates(ctx: ExtractContext): IocCandidate[] {
    const out: IocCandidate[] = [];
    COMBINED_IP_RE.lastIndex = 0;
    let m: RegExpExecArray | null = null;
    while ((m = COMBINED_IP_RE.exec(ctx.text))) {
      const ip = m[0];
      out.push({
        start: m.index,
        end: m.index + ip.length,
        value: ip,
      });
    }
    return out;
  },

  validate(candidate: IocCandidate): boolean {
    return isPublicRoutableIp(candidate.value);
  },
};
