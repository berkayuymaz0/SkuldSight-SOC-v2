import { getCatalogEntry } from '@/shared/integrations/catalog';
import { urlscanToLegacyFields } from '@/shared/scan/peer-to-flat';
import {
  URLSCAN_API_KEY,
  URLSCAN_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';

import type { IntegrationPlugin } from '../types';
import { lookupUrlscan } from './lookup';
import { testUrlscanConnection } from './urlscan';

const meta = getCatalogEntry('urlscan')!;

export const urlscanPlugin: IntegrationPlugin = {
  id: 'urlscan',
  displayNameKey: meta.displayNameKey,
  origins: [...meta.origins],
  capabilities: meta.capabilities,
  rateLimit: meta.rateLimit,
  storage: {
    apiKey: URLSCAN_API_KEY,
    apiKeySavedAt: URLSCAN_API_KEY_SAVED_AT,
  },
  lookup: lookupUrlscan,
  testConnection: testUrlscanConnection,
  toLegacyFields: urlscanToLegacyFields,
};
