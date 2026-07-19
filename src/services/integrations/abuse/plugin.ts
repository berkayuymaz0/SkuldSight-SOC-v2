// AbuseIPDB IntegrationPlugin kaydı.

import { getCatalogEntry } from '@/shared/integrations/catalog';
import { testAbuseApiConnection } from './abuse';
import { lookupAbuse } from './lookup';
import { abuseToLegacyFields } from './legacy';
import { registerPlugin } from '../registry';

const meta = getCatalogEntry('abuse')!;

registerPlugin({
  id: 'abuse',
  displayNameKey: meta.displayNameKey,
  origins: [...meta.origins],
  capabilities: meta.capabilities,
  rateLimit: meta.rateLimit,
  storage: { apiKey: 'abuseApiKey', apiKeySavedAt: 'abuseApiKeySavedAt' },
  lookup: lookupAbuse,
  testConnection: async (apiKey) => testAbuseApiConnection(apiKey ?? ''),
  toLegacyFields: abuseToLegacyFields,
});
