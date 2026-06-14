// Entegrasyon şablonunun public API barrel'ı; client ve parse modüllerini export eder.

export {
  API_BASE,
  INTEGRATION_ID,
  getApiKey,
  hasApiKey,
  integrationFetch,
  testApiConnection,
} from './client';
export type { IntegrationApiError } from './client';

export {
  buildRecentHistoryItem,
  extractIocDetails,
  extractStats,
  threatLevel,
  trimPayloadForHistory,
} from './parse';
export type { DetailRow, ProviderStats, ScanPayload } from './parse';
