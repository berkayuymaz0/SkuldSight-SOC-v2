// Shared runtime state for content-script IoC marking pipeline.

import type { CopySummaryConfig } from '@/shared/summary';
import type { SummaryPayload } from '@/shared/summary';
import type { ScanPresentationView } from '@/shared/scan/presentation';
import type { ContentIocKind } from '@/core/ioc/extract/types';
import type { IocMarkState } from '@/content/highlight/registry';

export type { ContentIocKind, IocRange } from '@/core/ioc/extract/types';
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
    harmless?: number;
    timeout?: number;
    failure?: number;
  };
  abuseipdb?: AbusePanelData;
  usom?: UsomPanelData;
  threatSeverity?: { level?: string };
  analysisFreshness?: { days?: number | null };
  pendingPeers?: string[];
  asyncPeersPending?: boolean;
  asyncPeersFailed?: boolean;
  persistError?: boolean;
  presentation?: ScanPresentationView;
  peerSlots?: Record<
    string,
    {
      status?: string;
      signals?: unknown;
      detail?: unknown;
      error?: string;
      errorKey?: string;
      errorVars?: Record<string, string | number>;
    }
  >;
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
// Debounce for mutation-driven domain scans.
export const DOMAIN_SCAN_DEBOUNCE_MS = 120;
// Debounce for scroll-triggered rescan scheduling.
export const SCROLL_SCAN_DEBOUNCE_MS = 180;
export const HOVER_CHIP_GRACE_MS = 350;
/** Extra hit-area around chip so the pointer can reach it without losing the mark. */
export const HOVER_CHIP_HIT_PAD_PX = 8;

/**
 * Non-destructive IoC mark: live Range registered in CSS.highlights.
 * No page-DOM mutation; paint is handled by the browser highlight layer.
 */
export interface IocMark {
  textNode: Text;
  start: number;
  end: number;
  kind: ContentIocKind;
  value: string;
  snapshot: string;
  range: Range;
  state: IocMarkState;
}

/** Mutable state shared across content modules. */
export const cs = {
  inlineScanCache: new Map<string, ContentScanResult>(),
  /** Bumps on each inline scan so stale port results cannot overwrite the panel. */
  inlineScanGeneration: 0,
  inlineScanPort: null as chrome.runtime.Port | null,
  domainPanel: null as HTMLDivElement | null,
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
  } as { ip: boolean; domain: boolean; url: boolean; file: boolean },
  contentIocDensity: 'normal' as 'subtle' | 'normal' | 'strong',
  contentIocChip: 'hover' as 'hover' | 'off',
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
