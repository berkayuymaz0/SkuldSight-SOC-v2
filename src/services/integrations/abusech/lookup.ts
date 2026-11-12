import { peerData, type IntegrationLookupResult } from '@/core/integrations';
import { toLookupError } from '@/core/integrations/provider-error';
import type { LookupContext } from '@/services/integrations/types';
import { getStoredApiKeyState } from '@/services/storage';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import type { AbusechSourceId } from '@/shared/integrations/abusech';
import { queryAbusech } from './client';

export async function lookupAbusech(id: AbusechSourceId, ctx: LookupContext): Promise<IntegrationLookupResult> {
  const { kind, value } = ctx.detected;
  if (kind === 'unknown' || !(getCatalogEntry(id)!.capabilities.iocKinds as string[]).includes(kind) ||
      (id === 'threatfox' && kind === 'file' && value.length === 40)) {
    return { integrationId: id, status: 'skipped' };
  }
  const state = await getStoredApiKeyState(id);
  if (!state.key || state.expired) {
    return { integrationId: id, status: 'disabled', errorKey: state.expired ? 'errorAbusechKeyExpired' : 'errorAbusechNoKey' };
  }
  try {
    const result = await queryAbusech(id, value, kind, state.key, { signal: ctx.signal });
    return {
      integrationId: id, status: 'ok',
      data: peerData(result, { threatLevel: result.found ? 'malicious' : 'unknown', listed: result.found }),
    };
  } catch (error) {
    if (ctx.signal?.aborted) throw error;
    return { integrationId: id, status: 'error', ...toLookupError(error, 'abuse.ch lookup failed') };
  }
}
