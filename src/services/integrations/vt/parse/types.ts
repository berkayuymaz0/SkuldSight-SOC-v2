// VT parse'a özgü JSON/rel tipleri; ScanPayload sahipliği shared/scan/legacy-payload.

export type {
  AbuseHistorySummary,
  AnalysisFreshness,
  DetailRow,
  DistinctLabel,
  EngineBreakdown,
  EngineRow,
  HeroChipMeta,
  HeroSummary,
  MitreTechniques,
  PopularThreatItem,
  RecentHistoryItem,
  RelPreview,
  RelPreviewItem,
  SandboxVerdict,
  ScanPayload,
  ThreatContext,
  ThreatLevel,
  ThreatSeverity,
  UsomPayloadSummary,
  VtStats,
} from '@/shared/scan/legacy-payload';

export {
  MAX_HISTORY_ENGINE_ROWS,
  MAX_HISTORY_MITRE_IDS,
  MAX_HISTORY_REL_ITEMS,
  MAX_HISTORY_REL_STR,
} from '@/shared/scan/legacy-payload';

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
