import { z } from 'zod';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import { OTX_API_KEY, OTX_API_KEY_SAVED_AT } from '@/shared/storage-keys';
import { PEER_TO_FLAT } from '@/shared/scan/peer-to-flat';
import { getStoredApiKeyState } from '@/services/storage';
import type { IntegrationPlugin } from '../types';
import { lookupOtx } from './lookup';
import { otxRequest } from './client';

const meta = getCatalogEntry('otx')!;
export const otxPlugin: IntegrationPlugin = {
  id: 'otx', displayNameKey: meta.displayNameKey, origins: [...meta.origins],
  capabilities: meta.capabilities, rateLimit: meta.rateLimit,
  storage: { apiKey: OTX_API_KEY, apiKeySavedAt: OTX_API_KEY_SAVED_AT },
  lookup: lookupOtx, toLegacyFields: PEER_TO_FLAT.otx,
  testConnection: async apiKey => {
    const stored = apiKey?.trim() ? null : await getStoredApiKeyState('otx');
    const key = apiKey?.trim() || (stored?.expired ? '' : stored?.key) || '';
    if (!key) {
      return { ok: false, error: 'no_api_key', detail: 'errorOtxNoKey', errorKey: 'errorOtxNoKey' };
    }
    try {
      // Unlike public general lookups, this official SDK endpoint requires authentication.
      const response = await otxRequest('/api/v1/pulses/subscribed?limit=1', key);
      if (!response.ok || !z.object({ results: z.array(z.unknown()) }).safeParse(response.data).success) {
        return {
          ok: false,
          error: 'request_failed',
          detail: 'errorOtxMalformed',
          errorKey: 'errorOtxMalformed',
        };
      }
      return { ok: true };
    } catch (error) {
      const { errorKey } = error as { errorKey?: string };
      const keyOrFallback = errorKey || 'errorOtxUnavailable';
      return {
        ok: false,
        error: errorKey === 'errorOtxUnauthorized' ? 'unauthorized' : 'request_failed',
        detail: keyOrFallback,
        errorKey: keyOrFallback,
      };
    }
  },
};
