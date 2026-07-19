// Peer entegrasyon plugin sözleşmesi (runtime lookup — services katmanı).

import type { IntegrationLookupResult, LookupContext } from '@/core/integrations';
import type { IntegrationCatalogEntry } from '@/shared/integrations/catalog';
import type { PeerLookupData } from '@/core/integrations';
import type { IntegrationRateLimitConfig } from '@/shared/rate-limits';
import type { TestConnectionResponse } from '@/messaging/protocol';

export type { IntegrationCatalogEntry, LookupContext };
export type { IntegrationLookupResult } from '@/core/integrations';

export interface IntegrationPlugin {
  id: string;
  displayNameKey: string;
  origins: string[];
  capabilities: IntegrationCatalogEntry['capabilities'];
  rateLimit?: { default: IntegrationRateLimitConfig };
  storage?: { apiKey?: string; apiKeySavedAt?: string; enabledKey?: string };
  lookup: (ctx: LookupContext) => Promise<IntegrationLookupResult>;
  testConnection?: (apiKey?: string) => Promise<TestConnectionResponse>;
  /** Canonical peer data → legacy flat ScanPayload alanları. */
  toLegacyFields?: (data: PeerLookupData) => Record<string, unknown>;
  /** Peer error durumu → legacy flat alanlar (ör. vtUnavailable). */
  toLegacyErrorFields?: (row: IntegrationLookupResult) => Record<string, unknown>;
}
