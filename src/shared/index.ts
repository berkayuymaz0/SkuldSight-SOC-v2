// Extension genelinde kullanılan paylaşımlı modüllerin geriye dönük barrel export'u.
// Yeni kod doğrudan alt modül import etmelidir: `@/shared/presets`, `@/shared/core` (bkz. docs/MODUL_SINIRLARI.md).

export {
  API_KEY_TTL_DAY_CHOICES,
  API_KEY_TTL_MS,
  DEFAULT_API_KEY_TTL_DAYS,
  DEFAULT_RATE_INTERVAL_SEC,
  MAX_RATE_INTERVAL_SEC,
  MIN_RATE_INTERVAL_SEC,
  STORAGE_KEYS,
  apiKeyTtlMs,
  clampRateSec,
  dayKeyFromTs,
  isApiKeyExpired,
  normalizeApiKeyTtlDays,
  normalizeIocInput,
} from './core';
export type { ApiKeyTtlDays, StorageKey } from './core';

export {
  clampIntervalMs,
  DEFAULT_RATE_LIMITS,
  INTEGRATION_RATE_LIMITS_KEY,
  INTERVAL_MS_MAX,
  INTERVAL_MS_MIN,
} from './rate-limits';
export type {
  IntegrationId,
  IntegrationRateLimitConfig,
  IntegrationRateLimits,
} from './rate-limits';

export {
  DEFAULT_ANALYTICS_DAYS_KEEP,
  DEFAULT_ANALYTICS_VERSION,
  defaultAbuseAnalytics,
  defaultAnalytics,
  normalizeAnalytics,
  pruneByDay,
} from './analytics';
export type {
  AbuseAnalytics,
  Analytics,
  KindCounts,
  NormalizeAnalyticsOptions,
  ThreatCounts,
} from './analytics';

export {
  ABUSE_OVERALL_DAY_CHOICES,
  ABUSE_WINDOW_DAY_CHOICES,
  DEFAULT_SCAN_PRESETS,
  IOC_KINDS,
  SCAN_PRESET_IDS,
  SCAN_PRESETS_VERSION,
  abusePresetSummaryCode,
  estimateAbuseCallsForPreset,
  estimateVtCallsForPreset,
  getDefaultScanPresetsMap,
  normalizeScanPresetsStorage,
  normalizeScanPresetKind,
  normalizeScanPresetProfile,
  normalizeScanPresetsMap,
  presetToAbuseFlags,
  presetToRuntimeFlags,
  resolvePresetForKind,
  storagePayloadFromPresets,
} from './presets';
export type {
  AbuseFlags,
  IocKind as PresetIocKind,
  LabelsMode,
  RelMode as PresetRelMode,
  RuntimeFlags,
  ScanPresetId,
  ScanPresetKind,
  ScanPresetProfile,
  ScanPresetsMap,
  ScanPresetsStoragePayload,
} from './presets';

export {
  abuseScoreToRiskTier,
  checkboxesFromRelMode,
  classifyVtTagTone,
  defaultCopySummaryFields,
  detectIocKind,
  findFileHashesInText,
  findUrlsInText,
  isFileHashToken,
  isIpv6,
  isLikelyHttpUrl,
  isPublicRoutableIp,
  mapTagsToHeroChips,
  normalizeCopySummaryFields,
  normalizeUrlCandidate,
  overlapsAny,
  payloadToBadgeRisk,
  prepareUrlForExternalScan,
  rangesOverlap,
  relModeFromCheckboxes,
  shortenHash,
} from './ioc';
export type {
  AbuseRiskTier,
  BadgeRisk,
  CopySummaryFieldKey,
  CopySummaryFields,
  CopySummaryKind,
  FileHashToken,
  HeroChip,
  IocKind,
  RelMode,
  TextRange,
  VtTagTone,
} from './ioc';

export {
  SUMMARY_DETAIL_ORDER,
  applyI18n,
  buildSummaryLine,
  renderCopySummary,
  buildDefaultCopySummaryConfig,
  normalizeCopySummaryConfig,
  resolveCopySummaryConfigFromStorage,
  listAllSummarySections,
  ensureSummaryContributorsRegistered,
  formatReputationSummary,
  formatSignatureDetailValue,
  resolveSignatureState,
  signatureStatusI18nKey,
} from './summary';
export type {
  ApplyI18nOptions,
  CopySummaryConfig,
  CopySummaryProfileId,
  SignatureInfo,
  SignatureState,
  SummaryDetailRow,
  SummaryPayload,
  SummarySectionDef,
  TranslateFn,
} from './summary';
