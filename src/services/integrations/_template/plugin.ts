// Şablon IntegrationPlugin — register-all'a import edin; catalog'a meta ekleyin.

import type { LookupContext } from '@/services/integrations/types';
import { registerPlugin } from '@/services/integrations/registry';
import type { IntegrationLookupResult } from '@/core/integrations';
import { peerData } from '@/core/integrations';

import { hasApiKey, integrationFetch, INTEGRATION_ID } from './client';
import { parseExampleResponse } from './parse';

async function lookupExample(ctx: LookupContext): Promise<IntegrationLookupResult> {
  if (!(await hasApiKey())) {
    return { integrationId: INTEGRATION_ID, status: 'disabled', errorKey: 'errorNoKey' };
  }
  try {
    const json = await integrationFetch(`/lookup?q=${encodeURIComponent(ctx.detected.value)}`);
    const data = parseExampleResponse(json);
    return {
      integrationId: INTEGRATION_ID,
      status: data.ok ? 'ok' : 'error',
      data: peerData(data, {
        threatLevel: data.ok ? 'clean' : 'unknown',
      }),
    };
  } catch (e) {
    const err = e as Error;
    return {
      integrationId: INTEGRATION_ID,
      status: 'error',
      error: err.message || 'lookup failed',
    };
  }
}

// Kopya sonrası: catalog + register-all'a ekleyip bu satırı açın.
// registerPlugin({
//   id: INTEGRATION_ID,
//   displayNameKey: 'optTabExample',
//   origins: ['https://example.com'],
//   capabilities: {
//     iocKinds: ['ip', 'domain'],
//     requiresApiKey: true,
//     timing: 'sync',
//   },
//   lookup: lookupExample,
// });

void lookupExample;
void registerPlugin;
