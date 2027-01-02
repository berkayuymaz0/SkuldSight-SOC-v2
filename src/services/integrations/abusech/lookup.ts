import { peerData, type IntegrationLookupResult } from '@/core/integrations';
import { toLookupError } from '@/core/integrations/provider-error';
import type { LookupContext } from '@/services/integrations/types';
import { getStoredApiKeyState } from '@/services/storage';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import type { AbusechResult, AbusechSourceId } from '@/shared/integrations/abusech';
import { queryAbusech } from './client';

/** ThreatFox: an IOC below this confidence grades as suspicious, not malicious. */
export const THREATFOX_MALICIOUS_MIN_CONFIDENCE = 50;

/**
 * URLhaus host lookups list every malicious URL ever served from a host, so
 * shared platforms (github.com, drive.google.com, …) match routinely. Only an
 * exact URL match is conclusive; a host with live payloads is suspicious and a
 * host whose listed URLs are all offline carries no current verdict.
 */
export function abusechThreatLevel(
  id: AbusechSourceId, kind: string, result: AbusechResult,
): 'malicious' | 'suspicious' | 'unknown' {
  if (!result.found) return 'unknown';
  if (id === 'threatfox') {
    const known = result.matches
      .map((m) => (m as { confidence?: number }).confidence)
      .filter((c): c is number => typeof c === 'number');
    // No confidence reported → keep the conservative malicious grade.
    if (known.length > 0 && Math.max(...known) < THREATFOX_MALICIOUS_MIN_CONFIDENCE) return 'suspicious';
    return 'malicious';
  }
  if (id !== 'urlhaus' || kind === 'url') return 'malicious';
  return result.matches.some((m) => m.status === 'online') ? 'suspicious' : 'unknown';
}

export async function lookupAbusech(id: AbusechSourceId, ctx: LookupContext): Promise<IntegrationLookupResult> {
  const { kind, value } = ctx.detected;
  if (kind === 'unknown' || !(getCatalogEntry(id)!.capabilities.iocKinds as string[]).includes(kind) ||
      (id === 'threatfox' && kind === 'file' && value.length === 40) ||
      // URLhaus host queries accept IPv4 addresses and names only.
      (id === 'urlhaus' && kind === 'ip' && value.includes(':'))) {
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
      data: peerData(result, { threatLevel: abusechThreatLevel(id, kind, result), listed: result.found }),
    };
  } catch (error) {
    if (ctx.signal?.aborted) throw error;
    return { integrationId: id, status: 'error', ...toLookupError(error, 'abuse.ch lookup failed') };
  }
}
