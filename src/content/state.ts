// Content script modül state'i — aktif badge, panel ve son tarama sonucu gibi sayfa başına durumu tutar.

import type { CopySummaryFields } from '@/shared/ioc';
import type { SummaryPayload } from '@/shared/summary';

export type ContentIocKind = 'domain' | 'ip' | 'url' | 'file';

export interface IocRange {
  start: number;
  end: number;
  value: string;
  kind: ContentIocKind;
  display?: string;
}

export interface AbusePanelData {
  ok?: boolean;
  error?: string;
  score?: number;
  totalReports?: number;
  categoryBreakdown?: Array<{
    categoryId?: number | string;
    categoryName?: string;
    count?: number;
  }>;
  abuseLink?: string;
}

export interface ContentScanResult extends SummaryPayload {
  stats?: SummaryPayload['stats'] & {
    harmless?: number;
    timeout?: number;
    failure?: number;
  };
  abuseipdb?: AbusePanelData;
  threatSeverity?: { level?: string };
  analysisFreshness?: { days?: number | null };
}

export const DOMAIN_BTN_ATTR = 'data-vt-domain-badge';
export const DOMAIN_VALUE_ATTR = 'data-vt-domain-value';
export const DOMAIN_TOKEN_ATTR = 'data-vt-domain-token';
export const IP_BTN_ATTR = 'data-vt-ip-badge';
export const IP_VALUE_ATTR = 'data-vt-ip-value';
export const IP_TOKEN_ATTR = 'data-vt-ip-token';
export const URL_BTN_ATTR = 'data-vt-url-badge';
export const URL_VALUE_ATTR = 'data-vt-url-value';
export const URL_TOKEN_ATTR = 'data-vt-url-token';
export const HASH_BTN_ATTR = 'data-vt-hash-badge';
export const HASH_VALUE_ATTR = 'data-vt-hash-value';
export const HASH_TOKEN_ATTR = 'data-vt-hash-token';

export const BADGE_ATTR_BY_KIND: Record<
  ContentIocKind,
  { btn: string; val: string }
> = {
  domain: { btn: DOMAIN_BTN_ATTR, val: DOMAIN_VALUE_ATTR },
  ip: { btn: IP_BTN_ATTR, val: IP_VALUE_ATTR },
  url: { btn: URL_BTN_ATTR, val: URL_VALUE_ATTR },
  file: { btn: HASH_BTN_ATTR, val: HASH_VALUE_ATTR },
};

export const TOKEN_ATTR_BY_KIND: Record<ContentIocKind, string> = {
  domain: DOMAIN_TOKEN_ATTR,
  ip: IP_TOKEN_ATTR,
  url: URL_TOKEN_ATTR,
  file: HASH_TOKEN_ATTR,
};

export const MAX_BADGES = 120;
export const MAX_TEXT_NODES_PER_FLUSH = 400;
export const MAX_MUTATION_ROOTS_PER_FLUSH = 60;
export const INLINE_SCAN_CACHE_MAX = 50;
export const DOMAIN_SCAN_DEBOUNCE_MS = 120;

export const DOMAIN_TEXT_RE =
  /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b/gi;

export const IPV4_OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
export const IPV4_FULL_RE = new RegExp(
  '^(?:' + IPV4_OCTET + ')(?:\\.(?:' + IPV4_OCTET + ')){3}$',
);
export const COMBINED_IP_RE = new RegExp(
  '\\b' +
    IPV4_OCTET +
    '(?:\\.' +
    IPV4_OCTET +
    '){3}\\b|\\b(?:(?:[A-Fa-f0-9]{1,4}:){7}[A-Fa-f0-9]{1,4}|(?:[A-Fa-f0-9]{1,4}:){1,7}:|(?:[A-Fa-f0-9]{1,4}:){1,6}:[A-Fa-f0-9]{1,4}|(?:[A-Fa-f0-9]{1,4}:){1,5}(?::[A-Fa-f0-9]{1,4}){1,2}|(?:[A-Fa-f0-9]{1,4}:){1,4}(?::[A-Fa-f0-9]{1,4}){1,3}|(?:[A-Fa-f0-9]{1,4}:){1,3}(?::[A-Fa-f0-9]{1,4}){1,4}|(?:[A-Fa-f0-9]{1,4}:){1,2}(?::[A-Fa-f0-9]{1,4}){1,5}|[A-Fa-f0-9]{1,4}:(?:(?::[A-Fa-f0-9]{1,4}){1,6})|:(?:(?::[A-Fa-f0-9]{1,4}){1,7}|:))\\b',
  'g',
);

/** Modüller arası paylaşılan, değiştirilebilir content script çalışma zamanı durumu. */
export const cs = {
  inlineScanCache: new Map<string, ContentScanResult>(),
  domainPanel: null as HTMLDivElement | null,
  observer: null as MutationObserver | null,
  blacklistRules: [] as string[],
  badgeCount: 0,
  domainScanDebounceTimer: null as number | null,
  domainScanIdleId: null as number | null,
  contentTheme: 'dark' as 'dark' | 'light',
  contentIocBadgesEnabled: true,
  contentCopySummaryFields: null as CopySummaryFields | null,
  panelLastScanResult: null as ContentScanResult | null,
  pendingMutationRoots: new Set<Element>(),
};
