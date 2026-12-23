// Tek peer yenileme — normal taramayla aynı profil, URL gizliliği ve süre sınırı.

import type { DetectedIoc } from '@/core/ioc/detect';
import type { LookupContext } from '@/services/integrations/types';
import { interactiveThrottlePriority } from '@/services/rate-limiter';

import { resolveDetectedForPeers, resolveLookupSettings, runPluginLookup } from './fan-out';
import { mergeIntegrationLookups, type IntegrationLookupResult } from './result';
import { toRunResult, type ScanRunResult } from './wire';

export interface SinglePeerRefresh {
  lookup: IntegrationLookupResult;
  /** Yalnız bu peer'ı içeren tarama sonucu — kayıtlı sonuca işlemek için. */
  result: ScanRunResult;
}

export async function runSinglePeerLookup(
  detected: DetectedIoc,
  plugin: { id: string; lookup: (ctx: LookupContext) => Promise<IntegrationLookupResult> },
): Promise<SinglePeerRefresh> {
  const settings = await resolveLookupSettings(detected, {});
  settings.throttlePriority = interactiveThrottlePriority();
  const resolved = await resolveDetectedForPeers(detected, settings);
  const raw = await runPluginLookup(plugin, { detected: resolved, settings });
  const scan = mergeIntegrationLookups(resolved.value, resolved.kind, [raw]);
  return { lookup: scan.byIntegration[plugin.id] ?? raw, result: toRunResult(scan) };
}
