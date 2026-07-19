// AbuseIPDB peer lookup.

import type { LookupContext } from '@/services/integrations/types';
import type { IntegrationLookupResult } from '@/core/integrations';
import { peerData } from '@/core/integrations';
import { abuseThreatFromScore } from '@/services/integrations/abuse/abuse-parse';
import { enrichAbuseForIp, hasAbuseApiKey } from '@/services/integrations/abuse';

export async function lookupAbuse(ctx: LookupContext): Promise<IntegrationLookupResult> {
  if (ctx.detected.kind !== 'ip') {
    return { integrationId: 'abuse', status: 'skipped' };
  }
  if (!(await hasAbuseApiKey())) {
    return { integrationId: 'abuse', status: 'disabled', errorKey: 'errorNoKey' };
  }

  try {
    const result = await enrichAbuseForIp(ctx.detected.value, { signal: ctx.signal });
    if (result.ok === true) {
      const level = abuseThreatFromScore(result.score);
      return {
        integrationId: 'abuse',
        status: 'ok',
        data: peerData(
          { abuseipdb: result },
          { threatLevel: level, score: typeof result.score === 'number' ? result.score : undefined },
        ),
      };
    }
    if (result.error === 'not_configured') {
      return { integrationId: 'abuse', status: 'disabled' };
    }
    return {
      integrationId: 'abuse',
      status: 'error',
      error: result.error ? String(result.error) : 'Abuse lookup failed',
      data: peerData({ abuseipdb: result }),
    };
  } catch (e) {
    if (ctx.signal?.aborted) {
      throw e;
    }
    const err = e as Error;
    return {
      integrationId: 'abuse',
      status: 'error',
      error: err.message ? String(err.message) : 'Abuse lookup failed',
    };
  }
}
