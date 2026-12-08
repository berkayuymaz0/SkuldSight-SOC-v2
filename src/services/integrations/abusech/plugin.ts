import { ABUSECH_SOURCES } from '@/shared/integrations/abusech';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import { PEER_TO_FLAT } from '@/shared/scan/peer-to-flat';
import { getStoredApiKeyState } from '@/services/storage';
import { ABUSECH_API_KEY, ABUSECH_API_KEY_SAVED_AT } from '@/shared/storage-keys';
import type { IntegrationPlugin } from '../types';
import { queryAbusech } from './client';
import { lookupAbusech } from './lookup';

// The three APIs share header auth and error semantics, but remain independent peers.
export const abusechPlugins: IntegrationPlugin[] = ABUSECH_SOURCES.map(({ id }) => {
  const meta = getCatalogEntry(id)!;
  return {
    id, displayNameKey: meta.displayNameKey, origins: [...meta.origins],
    capabilities: meta.capabilities, rateLimit: meta.rateLimit,
    storage: { apiKey: ABUSECH_API_KEY, apiKeySavedAt: ABUSECH_API_KEY_SAVED_AT },
    lookup: ctx => lookupAbusech(id, ctx),
    toLegacyFields: PEER_TO_FLAT[id],
    testConnection: async apiKey => {
      const stored = apiKey?.trim() ? null : await getStoredApiKeyState(id);
      const key = apiKey?.trim() || (stored?.expired ? '' : stored?.key) || '';
      if (!key) {
        return {
          ok: false,
          error: 'no_api_key',
          detail: 'errorAbusechNoKey',
          errorKey: 'errorAbusechNoKey',
        };
      }
      try {
        await queryAbusech(id, id === 'malwarebazaar' ? '0'.repeat(64) : 'example.com',
          id === 'malwarebazaar' ? 'file' : 'domain', key, { useThrottle: true });
        return { ok: true };
      } catch (error) {
        const row = error as { errorKey?: string };
        const keyOrFallback = row.errorKey || 'errorAbusechUnavailable';
        return {
          ok: false,
          error: row.errorKey === 'errorAbusechUnauthorized' ? 'unauthorized' : 'request_failed',
          detail: keyOrFallback,
          errorKey: keyOrFallback,
        };
      }
    },
  };
});
