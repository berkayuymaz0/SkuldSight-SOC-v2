// Shared runtime state for content-script IoC marking pipeline.

import type { CopySummaryConfig, SummaryPayloadLike as SummaryPayload } from '@/shared/summary/types';
import type { ScanPresentationView } from '@/shared/scan/presentation';
import type { MarkKind } from '@/shared/page-ioc/prefs';
import type { IocMarkState } from '@/content/highlight/registry';

export type { ContentIocKind, IocRange } from '@/core/ioc/extract/types';
export type { MarkKind } from '@/shared/page-ioc/prefs';
export type { IocMarkState } from '@/content/highlight/registry';

export interface AbusePanelData {
  ok?: boolean;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  score?: number;
  totalReports?: number;
  categoryBreakdown?: Array<{
    categoryId?: number | string;
    categoryName?: string;
    count?: number;
  }>;
  abuseLink?: string;
}

export interface UsomPanelData {
  ok?: boolean;
  listed?: boolean;
  applicable?: boolean;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
}

export interface ContentScanResult extends SummaryPayload {
  stats?: SummaryPayload['stats'] & {
    timeout?: number;
    failure?: number;
    confirmedTimeout?: number;
    typeUnsupported?: number;
  };
  presentation?: ScanPresentationView;
  threatSeverity?: { level?: string };
  asyncPeersFailed?: boolean;
  persistError?: boolean;
}

export const HOVER_CHIP_ATTR = 'data-vt-ioc-chip';
/** Kept so skip-rules ignore any leftover overlay roots from older builds. */
export const OVERLAY_ATTR = 'data-vt-badge-overlay';

/** Upper bound for CSS Highlight ranges / marks. */
export const MAX_MARKS = 600;
// Upper bound for text-node scan work in a single flush.
export const MAX_TEXT_NODES_PER_FLUSH = 400;
// Upper bound for mutation roots processed per flush.
export const MAX_MUTATION_ROOTS_PER_FLUSH = 60;
// Upper bound for pendingMutationRoots backlog before falling back to a full viewport pass
// (guards against unbounded growth on pages that dump many nodes between flushes).
export const MAX_PENDING_MUTATION_ROOTS = 500;
export const INLINE_SCAN_CACHE_MAX = 50;
export const INLINE_SCAN_CACHE_TTL_MS = 5 * 60 * 1000;
/** A result with a failed source is asked again soon, as in the background cache. */
export const INLINE_SCAN_CACHE_ERROR_TTL_MS = 30_000;
// Debounce for mutation-driven domain scans.
export const DOMAIN_SCAN_DEBOUNCE_MS = 120;
/** Heavier debounce when mutation backlog / full viewport pass is pending. */
export const DOMAIN_SCAN_DEBOUNCE_HEAVY_MS = 250;
/** Backlog size at which scheduleDomainScan uses the heavy debounce. */
export const DOMAIN_SCAN_DEBOUNCE_HEAVY_ROOTS = 40;
/** Idle-callback deadline slack after the debounce delay. */
export const DOMAIN_SCAN_IDLE_TIMEOUT_SLACK_MS = 50;
// Debounce for scroll-triggered rescan scheduling.
export const SCROLL_SCAN_DEBOUNCE_MS = 180;
export const HOVER_CHIP_GRACE_MS = 350;
/** Extra hit-area around chip so the pointer can reach it without losing the mark. */
export const HOVER_CHIP_HIT_PAD_PX = 8;

/**
 * Non-destructive IoC mark: live Range registered in CSS.highlights.
 * No page-DOM mutation; paint is handled by the browser highlight layer.
 */
export interface MarkPart {
  textNode: Text;
  start: number;
  end: number;
  snapshot: string;
}

export interface IocMark extends MarkPart {
  /** Further text nodes when markup splits the IoC (`evil<b>[.]</b>com`). */
  rest?: readonly MarkPart[];
  kind: MarkKind;
  value: string;
  /** Spans every part. */
  range: Range;
  state: IocMarkState;
  /** Well-known service or the page's own site: painted quietly until scanned. */
  common?: boolean;
}

/** Mutable state shared across content modules. */
export const cs = {
  inlineScanCache: new Map<string, { result: ContentScanResult; expiresAt: number }>(),
  /** Bumps on each inline scan so stale port results cannot overwrite the panel. */
  inlineScanGeneration: 0,
  inlineScanPort: null as chrome.runtime.Port | null,
  /** Clears overall scan timer + finishes the port session; set while an inline scan is live. */
  inlineScanSessionCleanup: null as (() => void) | null,
  domainPanel: null as HTMLDivElement | null,
  /** Draws the open panel again, e.g. after a language change; null while it is closed. */
  panelRedraw: null as (() => void) | null,
  /** Scans the open indicator again, past every cache; set with the panel. */
  panelRescan: null as (() => void) | null,
  /**
   * IoC mark whose Range anchors the open panel across scroll.
   * Prefer this over a hover-chip element (chip is hidden on scroll → 0×0 rect).
   */
  panelAnchorMark: null as IocMark | null,
  iocMarks: [] as IocMark[],
  hoverChip: null as HTMLButtonElement | null,
  hoverChipMark: null as IocMark | null,
  hoverChipHideTimer: null as number | null,
  hoverChipRafId: null as number | null,
  hoverChipPendingPointer: null as { x: number; y: number } | null,
  observer: null as MutationObserver | null,
  contentIocListMode: 'blacklist' as 'blacklist' | 'whitelist',
  blacklistRules: [] as string[],
  whitelistRules: [] as string[],
  contentIocKinds: {
    ip: true,
    domain: true,
    url: true,
    file: true,
    /** Also needs Heimdal to be started. */
    cve: false,
  } as Record<MarkKind, boolean>,
  contentIocDensity: 'normal' as 'subtle' | 'normal' | 'strong',
  contentIocChip: 'hover' as 'hover' | 'off',
  contentPanelScale: 1,
  domainScanDebounceTimer: null as number | null,
  domainScanIdleId: null as number | null,
  scrollScanDebounceTimer: null as number | null,
  contentTheme: 'dark' as 'dark' | 'light',
  /** False until settings load so we never paint before user preference is known. */
  contentIocBadgesEnabled: false,
  contentCopySummaryConfig: null as CopySummaryConfig | null,
  panelLastScanResult: null as ContentScanResult | null,
  pendingMutationRoots: new Set<Element>(),
};
