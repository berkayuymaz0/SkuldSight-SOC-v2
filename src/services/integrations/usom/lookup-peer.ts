// USOM peer lookup (async timing — Phase B / RUN_INTEGRATION_LOOKUP).

import { lookupUsomForIoc, usomThreatFromCriticality } from '@/services/integrations/usom';
import type { LookupContext } from '@/services/integrations/types';
import type { IntegrationLookupResult } from '@/core/integrations';
import { peerData } from '@/core/integrations';
import { toLookupError } from '@/core/integrations/provider-error';

export async function lookupUsom(ctx: LookupContext): Promise<IntegrationLookupResult> {
  const kind = ctx.detected.kind;
  if (kind !== 'ip' && kind !== 'domain' && kind !== 'url') {
    return { integrationId: 'usom', status: 'skipped' };
  }

  try {
    const usom = await lookupUsomForIoc(ctx.detected.value, kind, { signal: ctx.signal });
    if (!usom.ok) {
      return {
        integrationId: 'usom',
        status: 'error',
        error: usom.error || 'USOM lookup failed',
        ...(usom.errorKey ? { errorKey: usom.errorKey } : {}),
        data: peerData({ usom }),
      };
    }
    if (!usom.applicable) {
      return { integrationId: 'usom', status: 'skipped', data: peerData({ usom }) };
    }
    const threatLevel = usom.listed ? usomThreatFromCriticality(usom.criticality) : 'unknown';
    return {
      integrationId: 'usom',
      status: 'ok',
      data: peerData(
        { usom },
        {
          threatLevel,
          listed: usom.listed === true,
        },
      ),
    };
  } catch (e) {
    if (ctx.signal?.aborted) {
      throw e;
    }
    return {
      integrationId: 'usom',
      status: 'error',
      ...toLookupError(e, 'USOM lookup failed'),
    };
  }
}
