// Yapıştırılan metni IoC satırlarına böler ve tekrarları ayıklar.

import { detectIoc, isPublicRoutableIp } from '@/core/ioc/detect';
import { normalizeIocInput } from '@/shared/core';

export interface ScanInput {
  lines: string[];
  /** Repeated lines left out of `lines`. */
  duplicates: number;
}

const SEPARATORS = /[\s,;]+/;
const URL_START = /^h(?:tt|xx)ps?:/i;

function detect(value: string) {
  return detectIoc(normalizeIocInput(value));
}

export function isRecognizedIoc(value: string): boolean {
  return detect(value).kind !== 'unknown';
}

/** Private and reserved addresses are refused by every provider. */
export function isPrivateIpInput(value: string): boolean {
  const ioc = detect(value);
  return ioc.kind === 'ip' && !isPublicRoutableIp(ioc.value);
}

/**
 * Splits "a, b; c" only when every part is an IoC by itself. A line that already is one
 * IoC stays whole (URLs may contain commas), unless each part clearly starts its own URL.
 */
function splitLine(line: string): string[] {
  if (!SEPARATORS.test(line)) {
    return [line];
  }
  const parts = line.split(SEPARATORS).filter(Boolean);
  if (!parts.length || !parts.every(isRecognizedIoc)) {
    return [line];
  }
  if (isRecognizedIoc(line) && !parts.every((part) => URL_START.test(part))) {
    return [line];
  }
  return parts;
}

export function parseScanInput(raw: string): ScanInput {
  const lines: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const rawLine of String(raw || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }
    for (const part of splitLine(trimmed)) {
      const ioc = detect(part);
      // `evil[.]com` and `evil.com` are one lookup; unrecognised text only matches itself.
      const key = ioc.kind === 'unknown' ? part : `${ioc.kind}:${ioc.value}`;
      if (seen.has(key)) {
        duplicates += 1;
        continue;
      }
      seen.add(key);
      lines.push(part);
    }
  }
  return { lines, duplicates };
}
