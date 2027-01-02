// Domain ve email regex sabitleri — sayfa extract için.

import { DEFANG_DOT_SOURCES } from '@/core/ioc/normalize';

/** ASCII domain; TLD is letters or an IDN A-label (`xn--p1ai`). */
export const DOMAIN_TEXT_RE =
  /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:xn--[a-z0-9-]{1,59}|[a-z]{2,63})\b/gi;

/**
 * Internationalized (Unicode) domain candidates. Only used for tokens that
 * contain a non-ASCII character; the ASCII regex above runs first and wins on
 * overlap (e.g. `example.com` embedded in CJK text without spaces).
 */
export const IDN_DOMAIN_TEXT_RE =
  /(?<![\p{L}\p{N}\p{M}_-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}-]{0,61}[\p{L}\p{N}\p{M}])?\.)+\p{L}[\p{L}\p{M}]{1,62}(?![\p{L}\p{N}\p{M}_])/gu;

export const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/**
 * Cheap gate for textMayContainIoc: a dot or any refang dot form (derived from
 * the refang rules so the two cannot drift), `xn--`, or a non-ASCII token
 * containing a dot (IDN). The lengths are bounded so that long text without spaces
 * (CJK, `-----`) stays linear; a match only needs the end of a label.
 */
export const DOMAIN_PREFILTER_RE = new RegExp(
  `(?:[a-z0-9-]{1,63}(?:\\.|${DEFANG_DOT_SOURCES.join('|')}))+[a-z]{2,63}\\b` +
    '|xn--' +
    '|[^\\x00-\\x7f][^\\s.]{0,253}\\.[^\\s.]{2}',
  'i',
);

export const EMAIL_PREFILTER_RE = /\b[A-Za-z0-9._%+-]+@/;
