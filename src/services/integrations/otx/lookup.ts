import { peerData, type IntegrationLookupResult } from '@/core/integrations';
import { toLookupError } from '@/core/integrations/provider-error';
import type { LookupContext } from '@/services/integrations/types';
import { getStoredApiKeyState } from '@/services/storage';
import { queryOtx } from './client';

export async function lookupOtx(ctx: LookupContext): Promise<IntegrationLookupResult> {
  if (ctx.detected.kind === 'unknown') return { integrationId: 'otx', status: 'skipped' };
  const state = await getStoredApiKeyState('otx');
  if (!state.key || state.expired) return { integrationId: 'otx', status: 'disabled',
    errorKey: state.expired ? 'errorOtxKeyExpired' : 'errorOtxNoKey' };
  try {
    const result = await queryOtx(ctx.detected.value, ctx.detected.kind, state.key, ctx.signal);
    return { integrationId: 'otx', status: 'ok', data: peerData(result, { threatLevel: 'unknown' }) };
  } catch (error) {
    if (ctx.signal?.aborted) throw error;
    return { integrationId: 'otx', status: 'error', ...toLookupError(error, 'OTX lookup failed') };
  }
}
