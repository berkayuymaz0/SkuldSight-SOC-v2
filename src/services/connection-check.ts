// Bağlantı testi: açık kaynaklara anahtarsız ve IOC'siz küçük istekler gönderir.

import type { ProviderError } from '@/core/integrations/provider-error';
import { sleep, integrationRequest } from '@/services/http-client';
import { readNetworkStats } from '@/services/integrations/network-stats';
import { INTEGRATION_CATALOG, type IntegrationCatalogEntry } from '@/shared/integrations/catalog';
import {
  outcomeOfStatus,
  type ConnectionProbe,
  type NetworkOutcome,
  type NetworkStats,
} from '@/shared/integrations/network-outcome';

export const PROBES_PER_SOURCE = 3;
/** Spacing for keyed sources; without a key these requests use nobody's quota. */
const PROBE_GAP_MS = 1_500;

export interface ConnectionCheckResult {
  ok: true;
  probes: ConnectionProbe[];
  stats: NetworkStats;
}

function outcomeOfError(error: unknown): NetworkOutcome {
  const { errorKey, name } = error as ProviderError;
  if (errorKey === 'errorNetworkPage') return 'page';
  if (errorKey === 'errorNetworkProxyAuth') return 'proxyAuth';
  return name === 'TimeoutError' ? 'timeout' : 'dropped';
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

async function probe(entry: IntegrationCatalogEntry): Promise<ConnectionProbe> {
  const keyless = !entry.capabilities.requiresApiKey;
  const outcomes: NetworkOutcome[] = [];
  const reachedMs: number[] = [];
  for (let i = 0; i < PROBES_PER_SOURCE; i++) {
    if (i > 0 && !keyless) await sleep(PROBE_GAP_MS);
    let started = Date.now();
    try {
      const { status } = await integrationRequest({
        id: entry.id,
        url: entry.check.url,
        method: entry.check.method ?? 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'error',
        // Keyless sources limit by address, so the test shares their queue with scans.
        useThrottle: keyless,
        onAttempt: () => { started = Date.now(); },
        diagnostic: true,
      });
      const outcome = outcomeOfStatus(status);
      outcomes.push(outcome);
      if (outcome === 'ok') reachedMs.push(Date.now() - started);
    } catch (error) {
      outcomes.push(outcomeOfError(error));
    }
  }
  return { id: entry.id, outcomes, medianMs: median(reachedMs) };
}

let running: Promise<ConnectionCheckResult> | null = null;

/** A second call while a test runs gets the same result instead of doubling the requests. */
export function runConnectionCheck(enabled: Record<string, boolean>): Promise<ConnectionCheckResult> {
  running ??= (async () => {
    const entries = INTEGRATION_CATALOG.filter((entry) => enabled[entry.id] !== false);
    const probes = await Promise.all(entries.map(probe));
    return { ok: true as const, probes, stats: await readNetworkStats() };
  })().finally(() => {
    running = null;
  });
  return running;
}
