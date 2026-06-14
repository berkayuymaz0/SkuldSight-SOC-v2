// AbuseIPDB entegrasyonunun public API'si; istemci ve parse yardımcılarını tek import'tan sunar.

export {
  enrichAbuseForIp,
  hasAbuseApiKey,
  runAbuseLookup,
  testAbuseApiConnection,
  AbuseHttpError,
} from './abuse';
export type {
  AbuseConnectionTestResult,
  EnrichAbuseForIpOptions,
} from './abuse';

export {
  ABUSE_CATEGORIES,
  abuseThreatFromScore,
  buildAbuseCategorySummary,
  buildAbuseDetailRows,
  classifyAbuseHttpError,
  combineIpThreatLevel,
  mergeAbuseIntoIpPayload,
} from './abuse-parse';
export type {
  AbuseCategoryBreakdownItem,
  AbuseCategorySummary,
  AbuseEnrichmentResult,
  AbuseIpPayload,
  AbuseLookupFailure,
  AbuseLookupResult,
  AbuseLookupSuccess,
  AbuseNotConfigured,
  AbuseReport,
  ThreatLevel,
} from './abuse-parse';
