// Şablon IntegrationPlugin — register-all'a import edin; catalog'a meta ekleyin.
// Abort/signal/kit: abuse/usom + .cursor/skills/skuldsight-add-integration/patterns.md
//
// Bu dosyayı "uncomment edip çalıştır" diye kullanma — `_template` iskelet.
// Production peer: `integrations/abuse/plugin.ts` kopyala; meta = getCatalogEntry(id)!

import type { LookupContext } from '@/services/integrations/types';
import { registerIntegrationKit } from '@/services/integrations/register-kit';
import type { IntegrationLookupResult } from '@/core/integrations';
import { peerData } from '@/core/integrations';
import { toLookupError } from '@/core/integrations/provider-error';

import { hasApiKey, integrationFetch, INTEGRATION_ID } from './client';
import { parseExampleResponse } from './parse';

async function lookupExample(ctx: LookupContext): Promise<IntegrationLookupResult> {
  if (!(await hasApiKey())) {
    return { integrationId: INTEGRATION_ID, status: 'disabled', errorKey: 'errorNoKey' };
  }
  try {
    const json = await integrationFetch(`/lookup?q=${encodeURIComponent(ctx.detected.value)}`, {
      signal: ctx.signal,
    });
    const data = parseExampleResponse(json);
    return {
      integrationId: INTEGRATION_ID,
      status: data.ok ? 'ok' : 'error',
      data: peerData(data, {
        threatLevel: data.ok ? 'clean' : 'unknown',
      }),
    };
  } catch (e) {
    if (ctx.signal?.aborted) throw e;
    return {
      integrationId: INTEGRATION_ID,
      status: 'error',
      ...toLookupError(e, 'lookup failed'),
    };
  }
}

// Kopya sonrası: `register-all.ts` içinde
//   registerIntegrationKit({ plugin: examplePlugin, summary: exampleSummaryContributor })
// Fan-out: honour `ctx.signal`; peer hang also capped by Promise.race → errorPeerTimeout.

void lookupExample;
void registerIntegrationKit;
