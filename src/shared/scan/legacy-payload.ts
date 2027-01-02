// Legacy düz tarama payload tipleri — UI/history/port (Chrome-free shared).

import type { ThreatLevel } from '@/core/schemas/scan-result';
import type { HeroChip } from '@/shared/ioc';

export const MAX_HISTORY_REL_ITEMS = 5;
export const MAX_HISTORY_REL_STR = 200;
export const MAX_HISTORY_ENGINE_ROWS = 40;
export const MAX_HISTORY_MITRE_IDS = 40;

/** Align with Zod `vtStatsSchema` — extra counters optional (default 0 at compose/Heimdall). */
export interface VtStats {
  malicious: number;
  suspicious: number;
  undetected: number;
  harmless: number;
  timeout?: number;
  failure?: number;
  confirmedTimeout?: number;
  typeUnsupported?: number;
}

export type { ThreatLevel };

export interface ThreatSeverity {
  level: string;
  description: string;
  lastAnalysisDate: number | null;
}

export interface AnalysisFreshness {
  days: number;
  stale: boolean;
}

export interface SandboxVerdict {
  name: string;
  category: string;
  confidence: number | null;
  malwareNames: string[];
}

export interface EngineRow {
  engine: string;
  result: string;
  category: string;
}

export interface EngineBreakdown {
  summary: { totalEngines: number; vendorsFlagging: number };
  engines: EngineRow[];
}

export interface HeroChipMeta {
  type: string;
  value?: string;
  level?: string;
  state?: string;
}

export interface HeroSummary {
  subtitle: string;
  iocDisplay: string;
  tagChips: HeroChip[];
  chips: HeroChipMeta[];
}

export interface DetailRow {
  id: string;
  value: string;
}

export interface RelPreviewItem {
  label: string;
  iocKind: string;
  malicious: number;
  suspicious: number;
}

export interface RelPreview {
  relationship: string;
  items: RelPreviewItem[];
  count: number | null;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
}

export interface PopularThreatItem {
  value: string;
  count: number;
}

export interface DistinctLabel {
  label: string;
  count: number;
}

export interface ThreatContext {
  summary: {
    malicious: number;
    suspicious: number;
    totalEngines: number;
    vendorsFlagging: number;
  };
  suggestedLabel: string;
  popularNames: PopularThreatItem[];
  popularCategories: PopularThreatItem[];
  distinctLabels: DistinctLabel[];
}

export interface MitreTechniques {
  ids: string[];
  sandboxCount: number;
  source?: string;
}

export interface AbuseHistorySummary {
  ok: boolean;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  score?: unknown;
  totalReports?: unknown;
  windowDays?: unknown;
  overallDays?: unknown;
  includeReports?: boolean;
  reportsUnavailable?: boolean;
  windowReportTotal?: unknown;
  fetchedReports?: unknown;
  lastReportedAt?: string | null;
  abuseLink?: string;
  categoryBreakdown?: Array<{
    categoryId: unknown;
    categoryName: string;
    count: number;
  }>;
}

/** USOM lookup özeti — usom modülü ile yapısal uyumlu; cycle yok. */
export interface UsomPayloadSummary {
  ok: boolean;
  applicable: boolean;
  listed: boolean;
  match?: unknown;
  totalCount?: number;
  criticality?: number | null;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
}

/**
 * Düz (legacy) tarama sonucu — popup/history hâlâ bunu bekler.
 * Yeni kod ScanResult + toLegacyScanPayload kullanmalı.
 * Kanonik ad: `LegacyScanPayload` (alias aşağıda).
 */
export interface ScanPayload {
  ok?: boolean;
  /** When the sources answered (epoch ms); a cached result keeps its own time. */
  ts?: number;
  ioc?: string;
  iocKind?: string;
  stats?: VtStats;
  permalink?: string;
  threatLevel?: ThreatLevel;
  threatLevelVt?: ThreatLevel;
  threatLevelAbuse?: ThreatLevel;
  threatLevelUsom?: ThreatLevel;
  reputation?: number | string | null;
  hero?: HeroSummary;
  threatContext?: ThreatContext;
  extendedThreatLabels?: boolean;
  relationshipPreview?: RelPreview;
  relationshipPreviewSecondary?: RelPreview;
  mitreTechniques?: MitreTechniques;
  details?: DetailRow[];
  abuseipdb?: AbuseHistorySummary;
  usom?: UsomPayloadSummary;
  engineBreakdown?: EngineBreakdown;
  sandboxVerdicts?: SandboxVerdict[];
  threatSeverity?: ThreatSeverity;
  analysisFreshness?: AnalysisFreshness | null;
  lastAnalysisDate?: number;
  rawType?: string;
  vtObjectId?: string;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  vtUnavailable?: boolean;
  customVerdict?: {
    score: number;
    level: ThreatLevel | string;
    reasons?: string[];
  };
  queued?: boolean;
  queueAhead?: number;
  /** Presentation view for history rehydrate (optional; flat remains fallback). */
  presentation?: import('@/shared/scan/presentation').ScanPresentationView;
}

export interface RecentHistoryItem {
  ts: number;
  ioc?: string;
  kind?: string;
  stats?: VtStats;
  permalink?: string;
  threatLevel?: ThreatLevel;
  details: DetailRow[];
  reputation?: number | string;
  hero?: HeroSummary;
  threatContext?: ThreatContext;
  extendedThreatLabels?: boolean;
  relationshipPreview?: RelPreview;
  relationshipPreviewSecondary?: RelPreview;
  mitreTechniques?: MitreTechniques;
  abuseipdb?: AbuseHistorySummary;
  usom?: UsomPayloadSummary;
  threatLevelVt?: ThreatLevel;
  threatLevelAbuse?: ThreatLevel;
  threatLevelUsom?: ThreatLevel;
  sandboxVerdicts?: SandboxVerdict[];
  analysisFreshness?: AnalysisFreshness | null;
  vtObjectId?: string;
  vtUnavailable?: boolean;
  engineBreakdown?: EngineBreakdown;
  /** Slim presentation for rehydrate (prefer over inventing peerSlots from flat). */
  presentation?: import('@/shared/scan/presentation').ScanPresentationView;
}

/** Kanonik legacy flat tip adı — yeni kod bunu tercih etsin. */
export type LegacyScanPayload = ScanPayload;
/** @deprecated `LegacyScanPayload` kullanın */
export type LegacyScanPayloadView = LegacyScanPayload;
