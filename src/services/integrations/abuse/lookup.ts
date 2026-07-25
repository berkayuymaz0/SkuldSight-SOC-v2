// AbuseIPDB peer lookup.

import type { LookupContext } from '@/services/integrations/types';
import type { IntegrationLookupResult } from '@/core/integrations';
import { peerData } from '@/core/integrations';
import { abuseThreatFromScore } from '@/services/integrations/abuse/abuse-parse';
import { enrichAbuseForIp, hasAbuseApiKey } from '@/services/integrations/abuse';
import { toLookupError } from '@/core/integrations/provider-error';
import { presetToAbuseFlags, type AbuseFlags } from '@/shared/presets';

/** Fan-out injects scanPreset (or abuseFlags) via LookupContext.settings. */
function abuseFlagsFromContext(ctx: LookupContext): AbuseFlags {
  const settings = ctx.settings ?? {};
  const direct = settings.abuseFlags;
  if (direct && typeof direct === 'object') {
    const f = direct as AbuseFlags;
    return {
      includeReports: f.includeReports === true,
      maxAgeInDays: Number(f.maxAgeInDays) || 30,
      overallDays: Number(f.overallDays) || 90,
    };
  }
  return presetToAbuseFlags(settings.scanPreset);
}

export async function lookupAbuse(ctx: LookupContext): Promise<IntegrationLookupResult> {
  if (ctx.detected.kind !== 'ip') {
    return { integrationId: 'abuse', status: 'skipped' };
  }
  if (!(await hasAbuseApiKey())) {
    return { integrationId: 'abuse', status: 'disabled', errorKey: 'errorNoKey' };
  }

  try {
    const result = await enrichAbuseForIp(ctx.detected.value, {
      signal: ctx.signal,
      abuseFlags: abuseFlagsFromContext(ctx),
    });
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
      ...(result.errorKey ? { errorKey: String(result.errorKey) } : {}),
      ...(result.errorVars ? { errorVars: result.errorVars } : {}),
      data: peerData({ abuseipdb: result }),
    };
  } catch (e) {
    if (ctx.signal?.aborted) {
      throw e;
    }
    const mapped = toLookupError(e, 'Abuse lookup failed');
    return {
      integrationId: 'abuse',
      status: 'error',
      ...mapped,
    };
  }
}
