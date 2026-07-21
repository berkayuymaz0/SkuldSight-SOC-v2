// USOM IntegrationPlugin kaydı.

import { getCatalogEntry } from '@/shared/integrations/catalog';
import { lookupUsom } from './lookup-peer';
import { usomToLegacyFields } from '@/shared/scan/peer-to-flat';
import type { IntegrationPlugin } from '../types';
import { registerIntegrationKit } from '../register-kit';

const meta = getCatalogEntry('usom')!;

export const usomPlugin: IntegrationPlugin = {
  id: 'usom',
  displayNameKey: meta.displayNameKey,
  origins: [...meta.origins],
  capabilities: meta.capabilities,
  rateLimit: meta.rateLimit,
  lookup: lookupUsom,
  toLegacyFields: usomToLegacyFields,
};

registerIntegrationKit(usomPlugin);
