// VirusTotal IntegrationPlugin kaydı.

import { getCatalogEntry } from '@/shared/integrations/catalog';
import { testVtApiConnection } from './vt';
import { lookupVt } from './lookup';
import { vtToLegacyFields, vtToLegacyErrorFields } from './legacy';
import { registerPlugin } from '../registry';

const meta = getCatalogEntry('vt')!;

registerPlugin({
  id: 'vt',
  displayNameKey: meta.displayNameKey,
  origins: [...meta.origins],
  capabilities: meta.capabilities,
  rateLimit: meta.rateLimit,
  storage: { apiKey: 'vtApiKey', apiKeySavedAt: 'vtApiKeySavedAt' },
  lookup: lookupVt,
  testConnection: async (apiKey) => testVtApiConnection(apiKey ?? ''),
  toLegacyFields: vtToLegacyFields,
  toLegacyErrorFields: vtToLegacyErrorFields,
});
