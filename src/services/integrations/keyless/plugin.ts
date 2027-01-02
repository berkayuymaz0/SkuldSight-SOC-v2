import { getCatalogEntry } from '@/shared/integrations/catalog';
import { KEYLESS_SOURCES } from '@/shared/integrations/keyless';
import { PEER_TO_FLAT } from '@/shared/scan/peer-to-flat';
import type { IntegrationPlugin } from '../types';
import { lookupKeyless } from './lookup';

export const keylessPlugins: IntegrationPlugin[] = KEYLESS_SOURCES.map(({ id }) => {
  const meta = getCatalogEntry(id)!;
  return {
    id, displayNameKey: meta.displayNameKey, origins: [...meta.origins],
    capabilities: meta.capabilities, rateLimit: meta.rateLimit,
    lookup: (ctx) => lookupKeyless(id, ctx),
    toLegacyFields: PEER_TO_FLAT[id],
  };
});
