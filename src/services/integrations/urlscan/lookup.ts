import { peerData, type IntegrationLookupResult } from '@/core/integrations';
import { toLookupError } from '@/core/integrations/provider-error';
import type { LookupContext } from '@/services/integrations/types';
import { getStoredApiKeyState, storageGet } from '@/services/storage';
import { normalizeApiKeyTtlDays } from '@/shared/core';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import { API_KEY_TTL_DAYS_KEY } from '@/shared/storage-keys';

import { searchUrlscan } from './urlscan';

const SUPPORTED_KINDS = new Set(getCatalogEntry('urlscan')!.capabilities.iocKinds);

export async function lookupUrlscan(ctx: LookupContext): Promise<IntegrationLookupResult> {
  const kind = ctx.detected.kind;
  if (kind === 'unknown' || !SUPPORTED_KINDS.has(kind)) {
    return { integrationId: 'urlscan', status: 'skipped' };
  }

  const keyState = await getStoredApiKeyState('urlscan');
  if (keyState.expired) {
    const ttlData = await storageGet([API_KEY_TTL_DAYS_KEY]);
    const days = normalizeApiKeyTtlDays(ttlData[API_KEY_TTL_DAYS_KEY]);
    return {
      integrationId: 'urlscan',
      status: 'disabled',
      errorKey: 'errorUrlscanKeyExpired',
      errorVars: { days },
    };
  }
  if (!keyState.key) {
    return {
      integrationId: 'urlscan',
      status: 'disabled',
      errorKey: 'errorUrlscanNoKey',
    };
  }

  try {
    const result = await searchUrlscan(
      ctx.detected.value,
      kind,
      keyState.key,
      { signal: ctx.signal },
    );
    const threatLevel =
      result.classification === 'malicious'
        ? 'malicious'
        : result.classification === 'legitimate'
          ? 'clean'
          : 'unknown';
    return {
      integrationId: 'urlscan',
      status: 'ok',
      data: peerData({ urlscan: result }, { threatLevel }),
    };
  } catch (error) {
    if (ctx.signal?.aborted) {
      throw error;
    }
    return {
      integrationId: 'urlscan',
      status: 'error',
      ...toLookupError(error, 'URLScan.io lookup failed'),
    };
  }
}
