// IP regex sabitleri — sayfa extract ve IPv4 doğrulama için.

export const IPV4_OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';

export const IPV4_TEXT_RE = new RegExp(
  `\\b${IPV4_OCTET}(?:\\.${IPV4_OCTET}){3}\\b`,
  'g',
);

/**
 * IPv6 *candidate* token: hex digits, colons and dots (IPv4 tail) with at least
 * two colons, bounded by non-address characters. Deliberately loose — the full
 * token is validated by `isIpv6`, so a compressed address is never cut at `::`
 * (a regex alternation picks the first branch that fits, not the longest).
 */
export const IPV6_CANDIDATE_RE =
  /(?<![\w:.])(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f.]*(?![\w:])/g;

export const IP_PREFILTER_RE =
  /\b(?:\d{1,3}\.){3}\d{1,3}\b|(?:[A-Fa-f0-9]{1,4}:){2,}|::[A-Fa-f0-9]/;
