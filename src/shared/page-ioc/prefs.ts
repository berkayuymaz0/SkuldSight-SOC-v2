// Normalize on-page IoC appearance / detection settings (unit-testable).

import type { ContentIocKind } from '@/core/ioc/extract/types';

/** What can be marked on a page: indicators to scan, and CVE numbers to look up in Heimdal. */
export type MarkKind = ContentIocKind | 'cve';

export type ContentIocDensity = 'subtle' | 'normal' | 'strong';
export type ContentIocChipMode = 'hover' | 'off';

export type ContentIocKinds = Record<MarkKind, boolean>;

export const DEFAULT_CONTENT_IOC_KINDS: ContentIocKinds = {
  ip: true,
  domain: true,
  url: true,
  file: true,
  cve: true,
};

export function normalizeContentIocDensity(raw: unknown): ContentIocDensity {
  if (raw === 'subtle' || raw === 'strong') {
    return raw;
  }
  return 'normal';
}

export function normalizeContentIocChipMode(raw: unknown): ContentIocChipMode {
  return raw === 'off' ? 'off' : 'hover';
}

export function normalizeContentIocKinds(raw: unknown): ContentIocKinds {
  const out: ContentIocKinds = { ...DEFAULT_CONTENT_IOC_KINDS };
  if (!raw || typeof raw !== 'object') {
    return out;
  }
  const obj = raw as Record<string, unknown>;
  (['ip', 'domain', 'url', 'file', 'cve'] as const).forEach((k) => {
    if (typeof obj[k] === 'boolean') {
      out[k] = obj[k];
    }
  });
  return out;
}

export function isContentIocKindEnabled(
  kinds: ContentIocKinds,
  kind: MarkKind,
): boolean {
  return kinds[kind] !== false;
}
