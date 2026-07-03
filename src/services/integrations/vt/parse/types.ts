// VT parse, tarama sonucu ve geçmiş kaydı için paylaşılan tipler ile boyut limitleri.

import type { ThreatLevel } from '@/core/schemas/scan-result';
import type { UsomLookupResult } from '@/services/feeds/usom-address';
import type { HeroChip } from '@/shared/ioc';

export const MAX_HISTORY_REL_ITEMS = 5;
export const MAX_HISTORY_REL_STR = 200;
export const MAX_HISTORY_ENGINE_ROWS = 40;
export const MAX_HISTORY_MITRE_IDS = 40;

export interface VtStats {
  malicious: number;
  suspicious: number;
  undetected: number;
  harmless: number;
  timeout: number;
  failure: number;
  confirmedTimeout: number;
  typeUnsupported: number;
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
  score?: unknown;
  totalReports?: unknown;
  windowDays?: unknown;
  overallDays?: unknown;
  includeReports?: boolean;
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

export interface ScanPayload {
  ok?: boolean;
  ioc?: string;
  iocKind?: string;
  stats?: VtStats;
  permalink?: string;
  threatLevel?: ThreatLevel;
  threatLevelVt?: ThreatLevel;
  threatLevelAbuse?: ThreatLevel;
  reputation?: number | string | null;
  hero?: HeroSummary;
  threatContext?: ThreatContext;
  extendedThreatLabels?: boolean;
  relationshipPreview?: RelPreview;
  relationshipPreviewSecondary?: RelPreview;
  mitreTechniques?: MitreTechniques;
  details?: DetailRow[];
  abuseipdb?: AbuseHistorySummary;
  usom?: UsomLookupResult;
  threatLevelUsom?: ThreatLevel;
  [key: string]: unknown;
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
  threatLevelVt?: ThreatLevel;
  threatLevelAbuse?: ThreatLevel;
}

export type VtJson = {
  data?: {
    id?: string;
    type?: string;
    attributes?: Record<string, unknown>;
  };
  meta?: { count?: unknown };
};

export type RelPreviewConfig = {
  relationship: string;
  limit?: number;
};
