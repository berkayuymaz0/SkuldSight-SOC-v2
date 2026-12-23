// Popup, content panel ve port mesajlarında paylaşılan genişletilmiş tarama sonucu tipi.
// Flat alanlar `shared/scan/legacy-payload` (`LegacyScanPayload`) ile hizalı; UI sunum ekler.

import type { ThreatLevel, Verdict, VtStats } from '@/core/schemas/scan-result';

export interface RelationshipPreviewItem {
  label?: string;
  malicious?: number;
  suspicious?: number;
  iocKind?: string;
}

export interface RelationshipPreview {
  relationship?: string;
  count?: number;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  items?: RelationshipPreviewItem[];
}

export interface ScanResultHero {
  iocDisplay?: string;
  subtitle?: string;
  chips?: Array<{ type?: string; value?: string; level?: string; state?: string }>;
  tagChips?: Array<{ value?: string; tone?: string }>;
}

export interface ScanResultThreatContext {
  suggestedLabel?: string;
  popularNames?: Array<{ value: string; count?: number }>;
  popularCategories?: Array<{ value: string; count?: number }>;
  distinctLabels?: Array<{ label: string; count?: number }>;
}

export interface ScanResultPayload {
  ok?: boolean;
  ioc?: string;
  iocKind?: string;
  threatLevel?: ThreatLevel | string;
  threatLevelVt?: ThreatLevel | string;
  threatLevelAbuse?: ThreatLevel | string;
  stats?: VtStats | Record<string, number | undefined>;
  permalink?: string;
  reputation?: number | string | null;
  details?: Array<{ id: string; value: string }>;
  hero?: ScanResultHero;
  threatContext?: ScanResultThreatContext;
  extendedThreatLabels?: boolean;
  engineBreakdown?: {
    engines?: Array<{ engine?: string; category?: string; result?: string }>;
  };
  relationshipPreview?: RelationshipPreview;
  relationshipPreviewSecondary?: RelationshipPreview;
  mitreTechniques?: {
    error?: string;
    ids?: string[];
    source?: string;
    sandboxCount?: number;
  };
  sandboxVerdicts?: Array<{
    name?: string;
    category?: string;
    confidence?: number;
    malwareNames?: string[];
  }>;
  abuseipdb?: Record<string, unknown> & {
    error?: string;
    errorKey?: string;
    errorVars?: Record<string, string | number>;
    ok?: boolean;
  };
  usom?: Record<string, unknown> & {
    error?: string;
    errorKey?: string;
    errorVars?: Record<string, string | number>;
    ok?: boolean;
    applicable?: boolean;
    listed?: boolean;
  };
  threatLevelUsom?: ThreatLevel | string;
  customVerdict?: Verdict;
  vtUnavailable?: boolean;
  vtObjectId?: string;
  analysisFreshness?: { days?: number | null; stale?: boolean };
  /** Set only on a result reopened from history: when that scan was saved. */
  savedAt?: number;
  threatSeverity?: { level?: string };
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  error?: string;
  line?: string;
  status?: string;
  type?: string;
  index?: number;
  /** Streaming: hâlâ beklenen peer id'leri. */
  pendingPeers?: string[];
  /** Phase B / streaming — async veya pending peer kartları loading gösterebilir. */
  asyncPeersPending?: boolean;
  /** Non-streaming Phase B failed after terminalize — peers may be incomplete. */
  asyncPeersFailed?: boolean;
  /** History/analytics/context persist failed after an otherwise ok scan. */
  persistError?: boolean;
  /** SW compose çıktısı — birincil peer sunum kaynağı. */
  presentation?: import('@/shared/scan/presentation').ScanPresentationView;
  /** presentation.cards → slot durumları (disabled/skipped/ok). */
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
