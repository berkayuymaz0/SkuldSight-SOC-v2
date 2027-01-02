// Domain extractor — PSL doğrulama, IDN ve email / dosya adı bağlam filtreleri.

import {
  DOMAIN_PREFILTER_RE,
  DOMAIN_TEXT_RE,
  IDN_DOMAIN_TEXT_RE,
} from '@/core/ioc/patterns/domain';
import { isRegistrableDomain, toAsciiDomain } from '@/core/ioc/validate/domain';
import type { ExtractContext, IocCandidate, IocExtractor } from './types';

/**
 * ccTLDs that double as source-file extensions (`README.md`, `main.rs`). Real
 * domains on them are common (onet.pl, b92.rs), so they are dropped only with
 * an extra file-name signal. `.zip` / `.mov` are deliberately absent: they are
 * used for phishing and must stay visible.
 */
const CODE_EXTENSION_TLDS = new Set(['md', 'sh', 'rs', 'py', 'pl', 'pm', 'mk']);

const COMMON_FILE_STEMS = new Set([
  'readme', 'changelog', 'contributing', 'license', 'security', 'install', 'setup',
  'build', 'deploy', 'run', 'start', 'test', 'tests', 'main', 'lib', 'mod', 'index',
  'app', 'utils', 'util', 'config', 'script', 'manage', 'conftest', 'cargo', 'makefile',
  'rules', 'common', 'notes', 'todo',
]);

/** Single-label name on a code-extension TLD that reads like a file name. */
function looksLikeFileName(value: string, display: string, ctx: ExtractContext, start: number): boolean {
  const parts = value.split('.');
  if (parts.length !== 2 || !CODE_EXTENSION_TLDS.has(parts[1]!)) {
    return false;
  }
  const before = start > 0 ? ctx.original[start - 1] : '';
  if (before === '/' || before === '\\') {
    return true; // path context: src/main.rs
  }
  const stem = display.split('.')[0] ?? '';
  if (stem.length >= 2 && stem === stem.toUpperCase() && /[A-Z]/.test(stem)) {
    return true; // README.md, LICENSE.md
  }
  return COMMON_FILE_STEMS.has(parts[0]!);
}

export const domainExtractor: IocExtractor<'domain'> = {
  kind: 'domain',
  priority: 40,
  scannable: true,
  prefilterPattern: DOMAIN_PREFILTER_RE,

  findCandidates(ctx: ExtractContext): IocCandidate[] {
    const out: IocCandidate[] = [];
    let m: RegExpExecArray | null = null;
    // IDN pass first: to the ASCII regex a non-ASCII letter is a word boundary,
    // so `örnek.com.tr` would otherwise yield `rnek.com.tr`. Candidates are
    // validated in order and the first valid one occupies the span; an invalid
    // IDN token (e.g. `example.com` glued into CJK text) falls through to ASCII.
    IDN_DOMAIN_TEXT_RE.lastIndex = 0;
    while ((m = IDN_DOMAIN_TEXT_RE.exec(ctx.text))) {
      const full = m[0];
      if (!/[^\x00-\x7f]/.test(full)) {
        continue;
      }
      const ascii = toAsciiDomain(full);
      if (!ascii) {
        continue;
      }
      out.push({ start: m.index, end: m.index + full.length, value: ascii, display: full });
    }
    DOMAIN_TEXT_RE.lastIndex = 0;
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
    if (looksLikeFileName(candidate.value, candidate.display ?? candidate.value, ctx, candidate.start)) {
      return false;
    }
    return isRegistrableDomain(candidate.value);
  },
};
