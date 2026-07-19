// Peer fan-out: enabled plugin'leri fazına göre paralel çalıştırıp ScanResult birleştirir.

import type { DetectedIoc } from '@/core/ioc/detect';
import { getPlugins, getPluginsForKind } from '@/services/integrations/registry';
import type { LookupContext } from '@/services/integrations/types';
import { storageGet } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import {
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
  normalizeIntegrationEnabledMap,
  resolveIntegrationEnabledRaw,
} from '@/shared/integrations/catalog';
import { prepareUrlForExternalScan } from '@/shared/ioc';
import { presetToRuntimeFlags, type RuntimeFlags } from '@/shared/presets';

import { loadScanPresetProfile } from './presets-runtime';
import {
  mergeIntegrationLookups,
  mergeScanResults,
  type IntegrationLookupResult,
  type ScanResult,
} from './result';

export type FanOutPhase = 'sync' | 'async' | 'all';

const SKIP_EXTRAS_FLAGS: RuntimeFlags = {
  relPreview: false,
  relSecondary: false,
  engineBreakdown: false,
  mitre: false,
};

export interface FanOutOptions {
  signal?: AbortSignal;
  skipExtras?: boolean;
  skipPolling?: boolean;
  bypassCache?: boolean;
  /**
   * sync: sync|either (blocking scan)
   * async: yalnız async (Phase B slots)
   * all: hepsi
   */
  phase?: FanOutPhase;
  /** Bu koşuda atlanacak peer id'leri (storage yazmaz; örn. batch without abuse). */
  skipIntegrationIds?: string[];
  /** VT enrich bayrakları vb. — LookupContext.settings */
  settings?: Record<string, unknown>;
  /** Orchestrator önceden okuduysa tekrar storageGet yok. */
  enabledMap?: Record<string, boolean>;
}

export async function readEnabledMap(): Promise<Record<string, boolean>> {
  const data = await storageGet([INTEGRATION_ENABLED_KEY, INTEGRATION_ENABLED_KEY_LEGACY]);
  return normalizeIntegrationEnabledMap(resolveIntegrationEnabledRaw(data));
}

async function resolveLookupSettings(
  detected: DetectedIoc,
  opts: FanOutOptions,
): Promise<Record<string, unknown>> {
  if (opts.settings) {
    return { ...opts.settings };
  }
  if (opts.skipExtras) {
    return { scanFlags: SKIP_EXTRAS_FLAGS, scanPreset: null };
  }
  const scanPreset = await loadScanPresetProfile(detected.kind);
  return {
    scanPreset,
    scanFlags: presetToRuntimeFlags(scanPreset),
  };
}

/** scanFullUrls=false iken query/hash kırp — tüm peer'lara aynı değer gider. */
async function resolveDetectedForPeers(
  detected: DetectedIoc,
  settings: Record<string, unknown>,
): Promise<DetectedIoc> {
  if (detected.kind !== 'url') {
    return detected;
  }
  let scanFullUrls = settings.scanFullUrls;
  if (typeof scanFullUrls !== 'boolean') {
    const settingsData = await storageGet([STORAGE_KEYS.scanFullUrls]);
    scanFullUrls = settingsData[STORAGE_KEYS.scanFullUrls] === true;
    settings.scanFullUrls = scanFullUrls;
  }
  settings.urlPrepared = true;
  return {
    kind: detected.kind,
    value: prepareUrlForExternalScan(detected.value, scanFullUrls === true),
  };
}

export async function runPeerLookups(
  detected: DetectedIoc,
  opts: FanOutOptions = {},
): Promise<ScanResult> {
  const enabled = opts.enabledMap ?? (await readEnabledMap());
  const phase: FanOutPhase = opts.phase ?? 'sync';
  const skip = new Set(opts.skipIntegrationIds ?? []);
  const settings = await resolveLookupSettings(detected, opts);
  const resolved = await resolveDetectedForPeers(detected, settings);

  const plugins = getPluginsForKind(resolved.kind, { phase }).filter((p) => {
    if (skip.has(p.id)) {
      return false;
    }
    if (enabled[p.id] === false) {
      return false;
    }
    return true;
  });

  const ctx: LookupContext = {
    detected: resolved,
    signal: opts.signal,
    bypassCache: opts.bypassCache,
    vt: {
      skipExtras: opts.skipExtras,
      skipPolling: opts.skipPolling,
    },
    settings,
  };

  const settled = await Promise.allSettled(plugins.map((p) => p.lookup(ctx)));
  const lookups: IntegrationLookupResult[] = settled.map((row, i) => {
    const id = plugins[i]!.id;
    if (row.status === 'fulfilled') {
      return row.value;
    }
    // Yalnız gerçek abort — AbortError adı tek başına tüm fan-out'u düşürmez
    if (opts.signal?.aborted) {
      throw row.reason;
    }
    const err = row.reason as Error;
    return {
      integrationId: id,
      status: 'error' as const,
      error: err?.message ? String(err.message) : 'lookup failed',
    };
  });

  // Disabled peer'ları faz (sync/async) fark etmeksizin damgala — UI/Phase B için.
  for (const p of getPlugins()) {
    if (lookups.some((l) => l.integrationId === p.id)) {
      continue;
    }
    if (!(p.capabilities.iocKinds as string[]).includes(resolved.kind)) {
      continue;
    }
    if (skip.has(p.id)) {
      continue;
    }
    if (enabled[p.id] === false) {
      lookups.push({ integrationId: p.id, status: 'disabled' });
    }
  }

  return mergeIntegrationLookups(resolved.value, resolved.kind, lookups);
}

/** Phase B: async peer'ları çalıştırıp mevcut sonuca birleştirir. */
export async function runAsyncPeerLookups(
  detected: DetectedIoc,
  base: ScanResult,
  opts: Omit<FanOutOptions, 'phase'> = {},
): Promise<ScanResult> {
  const asyncResult = await runPeerLookups(detected, { ...opts, phase: 'async' });
  return mergeScanResults(base, asyncResult);
}
