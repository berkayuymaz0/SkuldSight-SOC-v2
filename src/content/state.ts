// Shared runtime state for content-script badge pipeline.

import type { CopySummaryFields } from '@/shared/ioc';
import type { SummaryPayload } from '@/shared/summary';
import type { ContentIocKind } from '@/core/ioc/extract/types';

export type { ContentIocKind, IocRange } from '@/core/ioc/extract/types';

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
export const IP_BTN_ATTR = 'data-vt-ip-badge';
export const IP_VALUE_ATTR = 'data-vt-ip-value';
export const URL_BTN_ATTR = 'data-vt-url-badge';
export const URL_VALUE_ATTR = 'data-vt-url-value';
export const HASH_BTN_ATTR = 'data-vt-hash-badge';
export const HASH_VALUE_ATTR = 'data-vt-hash-value';

export const BADGE_ATTR_BY_KIND: Record<
  ContentIocKind,
  { btn: string; val: string }
> = {
  domain: { btn: DOMAIN_BTN_ATTR, val: DOMAIN_VALUE_ATTR },
  ip: { btn: IP_BTN_ATTR, val: IP_VALUE_ATTR },
  url: { btn: URL_BTN_ATTR, val: URL_VALUE_ATTR },
  file: { btn: HASH_BTN_ATTR, val: HASH_VALUE_ATTR },
};

// Hard cap to avoid excessive overlay DOM nodes and sync cost.
export const MAX_BADGES = 120;
// Upper bound for text-node scan work in a single flush.
export const MAX_TEXT_NODES_PER_FLUSH = 400;
// Upper bound for mutation roots processed per flush.
export const MAX_MUTATION_ROOTS_PER_FLUSH = 60;
export const INLINE_SCAN_CACHE_MAX = 50;
// Debounce for mutation-driven domain scans.
export const DOMAIN_SCAN_DEBOUNCE_MS = 120;
// Debounce for scroll-triggered rescan scheduling.
export const SCROLL_SCAN_DEBOUNCE_MS = 180;
export const OVERLAY_ATTR = 'data-vt-badge-overlay';

/** Overlay badge anchored to a live text node + character offsets (non-destructive). */
export interface IocHit {
  textNode: Text;
  start: number;
  end: number;
  kind: ContentIocKind;
  value: string;
  badge: HTMLButtonElement;
  snapshot: string;
}

/** Remove a single hit entry and its badge element. */
export function removeHit(hit: IocHit): void {
  hit.badge.remove();
  const idx = cs.iocHits.indexOf(hit);
  if (idx >= 0) {
    cs.iocHits.splice(idx, 1);
  }
}

/** Drop hits that are currently hidden to free budget. */
export function pruneHiddenHits(): void {
  for (let i = cs.iocHits.length - 1; i >= 0; i--) {
    const hit = cs.iocHits[i]!;
    if (hit.badge.hidden) {
      removeHit(hit);
    }
  }
}

/** Reclaim badge capacity by pruning detached/hidden entries when needed. */
export function reclaimBadgeBudget(): void {
  pruneDetachedHits();
  if (cs.iocHits.length >= MAX_BADGES) {
    pruneHiddenHits();
  }
}

/** Returns true if more badges can be accepted after budget reclamation. */
export function canAcceptMoreBadgesNow(): boolean {
  reclaimBadgeBudget();
  return cs.iocHits.length < MAX_BADGES;
}

/** Remove hits whose source text nodes are detached from DOM. */
export function pruneDetachedHits(): void {
  for (let i = cs.iocHits.length - 1; i >= 0; i--) {
    const hit = cs.iocHits[i]!;
    if (!hit.textNode.isConnected) {
      removeHit(hit);
    }
  }
}

/** Remove every hit bound to a specific text node. */
export function removeHitsForTextNode(textNode: Text): void {
  for (let i = cs.iocHits.length - 1; i >= 0; i--) {
    const hit = cs.iocHits[i]!;
    if (hit.textNode === textNode) {
      removeHit(hit);
    }
  }
}

/** Mutable state shared across content modules. */
export const cs = {
  inlineScanCache: new Map<string, ContentScanResult>(),
  domainPanel: null as HTMLDivElement | null,
  overlayRoot: null as HTMLElement | null,
  iocHits: [] as IocHit[],
  observer: null as MutationObserver | null,
  blacklistRules: [] as string[],
  domainScanDebounceTimer: null as number | null,
  domainScanIdleId: null as number | null,
  scrollScanDebounceTimer: null as number | null,
  badgeSyncRafId: null as number | null,
  contentTheme: 'dark' as 'dark' | 'light',
  contentIocBadgesEnabled: true,
  contentCopySummaryFields: null as CopySummaryFields | null,
  panelLastScanResult: null as ContentScanResult | null,
  pendingMutationRoots: new Set<Element>(),
};
