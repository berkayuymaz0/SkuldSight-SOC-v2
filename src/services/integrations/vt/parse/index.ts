// VT parse modülünün public API barrel'ı; tüm ayrıştırma yardımcılarını tek noktadan export eder.

export type { DetectedIoc, IocKind } from '@/core/ioc/detect';
export { detectIoc } from '@/core/ioc/detect';

export {
  MAX_HISTORY_ENGINE_ROWS,
  MAX_HISTORY_MITRE_IDS,
  MAX_HISTORY_REL_ITEMS,
  MAX_HISTORY_REL_STR,
} from './types';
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
  VtStats,
} from './types';

export { extractStats, threatLevel } from './stats';
export {
  formatAnalysisFreshness,
  extractEngineBreakdown,
  extractReputation,
  extractSandboxVerdicts,
  extractThreatContext,
  extractThreatSeverity,
  mapPopularThreatItems,
} from './threat';
export {
  formatBytes,
  formatDnsRecordValues,
  formatHttpsCertSummary,
  formatRedirectChain,
  formatTagsList,
  formatVtUnix,
  formatWhoisSummary,
  joinLimited,
  stringifyCategories,
  truncateStr,
  urlToVtId,
} from './format';
export { buildHeroSummary, extractIocDetails } from './hero-details';
export {
  inferRelItemKind,
  parseRelationshipPreviewResponse,
  relationshipPreviewPath,
  resolutionItemLabel,
} from './relationships';
export {
  collectMitreFromAttributes,
  extractMitreFromBehavioursJson,
  extractMitreFromFileAttributes,
  mitreIdFromString,
} from './mitre';
export {
  buildRecentHistoryItem,
  trimAbuseForHistory,
  trimUsomForHistory,
  trimPayloadForHistory,
} from '@/shared/scan/history-trim';
export { guiPermalink } from './permalink';
