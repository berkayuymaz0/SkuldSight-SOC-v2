// IP extractor — public routable IPv4/IPv6.

import { isIpv6, isPublicRoutableIp } from '@/core/ioc/validate/ip';
import { IP_PREFILTER_RE, IPV4_TEXT_RE, IPV6_CANDIDATE_RE } from '@/core/ioc/patterns/ip';
import type { ExtractContext, IocCandidate, IocExtractor } from './types';

/**
 * `1.3.6.1.4.1.311` (OID) or `1.2.3.4.5`: a 4-part slice of a longer dotted
 * number run is not an address. A standalone `2.1.0.12` still counts.
 */
function isSliceOfLongerDottedNumber(text: string, start: number, end: number): boolean {
  return /\d\.$/.test(text.slice(Math.max(0, start - 2), start)) ||
    /^\.\d/.test(text.slice(end, end + 2));
}

/**
 * Page text heuristics only: real public IPv6 traffic is global unicast
 * (2000::/3). This drops code tokens like `abc::def` / `dead::beef` that are
 * syntactically valid but never routable.
 */
function isGlobalUnicastIpv6(value: string): boolean {
  const first = value.split(':')[0] ?? '';
  if (!/^[0-9a-f]{4}$/i.test(first)) {
    return false;
  }
  const n = parseInt(first, 16);
  return n >= 0x2000 && n <= 0x3fff;
}

export const ipExtractor: IocExtractor<'ip'> = {
  kind: 'ip',
  priority: 30,
  scannable: true,
  prefilterPattern: IP_PREFILTER_RE,

  findCandidates(ctx: ExtractContext): IocCandidate[] {
    const out: IocCandidate[] = [];
    let m: RegExpExecArray | null = null;
    IPV4_TEXT_RE.lastIndex = 0;
    while ((m = IPV4_TEXT_RE.exec(ctx.text))) {
      const end = m.index + m[0].length;
      if (isSliceOfLongerDottedNumber(ctx.text, m.index, end)) {
        continue;
      }
      out.push({ start: m.index, end, value: m[0] });
    }
    IPV6_CANDIDATE_RE.lastIndex = 0;
    while ((m = IPV6_CANDIDATE_RE.exec(ctx.text))) {
      // Sentence punctuation may follow an address: `… 2001:db8::1.`
      const token = m[0].replace(/\.+$/, '');
      if (!isIpv6(token) || !isGlobalUnicastIpv6(token)) {
        continue;
      }
      out.push({ start: m.index, end: m.index + token.length, value: token.toLowerCase() });
    }
    return out;
  },

  validate(candidate: IocCandidate): boolean {
    return isPublicRoutableIp(candidate.value);
  },
};
