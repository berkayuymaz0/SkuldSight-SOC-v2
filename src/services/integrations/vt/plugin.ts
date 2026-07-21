// VirusTotal IntegrationPlugin kaydı.

import { getCatalogEntry } from '@/shared/integrations/catalog';
import { VT_API_KEY, VT_API_KEY_SAVED_AT } from '@/shared/storage-keys';
import { testVtApiConnection } from './vt';
import { lookupVt } from './lookup';
import { vtToLegacyFields, vtToLegacyErrorFields } from '@/shared/scan/peer-to-flat';
import { registerIntegrationKit } from '../register-kit';
import type { IntegrationPlugin } from '../types';

const meta = getCatalogEntry('vt')!;

export const vtPlugin: IntegrationPlugin = {
  id: 'vt',
  displayNameKey: meta.displayNameKey,
  origins: [...meta.origins],
  capabilities: meta.capabilities,
  rateLimit: meta.rateLimit,
  storage: { apiKey: VT_API_KEY, apiKeySavedAt: VT_API_KEY_SAVED_AT },
  lookup: lookupVt,
  testConnection: async (apiKey) => testVtApiConnection(apiKey ?? ''),
  toLegacyFields: vtToLegacyFields,
  toLegacyErrorFields: vtToLegacyErrorFields,
};

registerIntegrationKit(vtPlugin);
