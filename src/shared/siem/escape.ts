// IoC değerini platformun dize kuralına göre kaçırır; değer sorgunun yapısını değiştiremez.

import type { SiemPlatform } from './templates';

/** Line breaks and other control characters could end the string or the line. */
function dropControlChars(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '');
}

const escapeKql = (value: string): string => value.replace(/[\\"']/g, '\\$&');

const ESCAPES: Record<SiemPlatform, (value: string) => string> = {
  kql: escapeKql,
  sentinel: escapeKql,
  spl: (value) => value.replace(/[\\"]/g, '\\$&'),
  // `*` and `?` are Sigma wildcards; the YAML string is single-quoted.
  sigma: (value) => value.replace(/[\\*?]/g, '\\$&').replace(/'/g, "''"),
  aql: (value) => value.replace(/'/g, "''"),
};

export function escapeSiemValue(platform: SiemPlatform, value: string): string {
  return ESCAPES[platform](dropControlChars(value));
}
