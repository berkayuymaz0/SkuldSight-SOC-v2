// USOM IntegrationPlugin kaydı.

import { getCatalogEntry } from '@/shared/integrations/catalog';
import { lookupUsom } from './lookup-peer';
import { usomToLegacyFields } from './legacy';
import { registerPlugin } from '../registry';

const meta = getCatalogEntry('usom')!;

registerPlugin({
  id: 'usom',
  displayNameKey: meta.displayNameKey,
  origins: [...meta.origins],
  capabilities: meta.capabilities,
  lookup: lookupUsom,
  toLegacyFields: usomToLegacyFields,
});
