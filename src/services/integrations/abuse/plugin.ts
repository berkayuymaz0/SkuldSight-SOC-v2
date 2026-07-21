// AbuseIPDB IntegrationPlugin kaydı.

import { getCatalogEntry } from '@/shared/integrations/catalog';
import { testAbuseApiConnection } from './abuse';
import { lookupAbuse } from './lookup';
import { abuseToLegacyFields } from '@/shared/scan/peer-to-flat';
import type { IntegrationPlugin } from '../types';
import { registerIntegrationKit } from '../register-kit';
import { ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT } from '@/shared/storage-keys';

const meta = getCatalogEntry('abuse')!;

export const abusePlugin: IntegrationPlugin = {
  id: 'abuse',
  displayNameKey: meta.displayNameKey,
  origins: [...meta.origins],
  capabilities: meta.capabilities,
  rateLimit: meta.rateLimit,
  storage: { apiKey: ABUSE_API_KEY, apiKeySavedAt: ABUSE_API_KEY_SAVED_AT },
  lookup: lookupAbuse,
  testConnection: async (apiKey) => testAbuseApiConnection(apiKey ?? ''),
  toLegacyFields: abuseToLegacyFields,
};

registerIntegrationKit(abusePlugin);
