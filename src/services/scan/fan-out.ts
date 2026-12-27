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
import {
  PEER_LOOKUP_TIMEOUT_MS,
  VT_PEER_LOOKUP_TIMEOUT_MS,
} from '@/shared/scan/timeouts';
import { logBackgroundError } from '@/shared/log-background-error';

import { loadScanPresetProfile } from './presets-runtime';
import {
  mergeIntegrationLookups,
  mergeScanResults,
  type IntegrationLookupResult,
  type ScanResult,
} from './result';
import { isLookupTimeoutError, toLookupError } from '@/core/integrations/provider-error';
import {
  getProviderDegradeReason,
  isProviderDegraded,
} from '@/services/integrations/provider-health';
import { countNetwork } from '@/services/integrations/network-stats';
import { getRateLimitConfig } from '@/services/rate-limiter/registry';
import { bindThrottlePriority } from '@/services/rate-limiter/request-priority';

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
  /** Ignore in-memory provider-health TTL (force all peers). */
  ignoreProviderHealth?: boolean;
  /**
   * Rate-limiter queue priority for peer HTTP (interactive 10, batch 0).
   * Bound to peer AbortSignal for concurrent scans.
   */
  throttlePriority?: number;
}

function shouldSkipDegradedProvider(
  pluginId: string,
  opts: FanOutOptions,
): boolean {
  if (opts.ignoreProviderHealth) {
    return false;
  }
  // Single-peer retry: clearProviderDegraded (RUN_INTEGRATION_LOOKUP) is the live path.
  return isProviderDegraded(pluginId);
}

function degradedLookupStamp(pluginId: string): IntegrationLookupResult {
  countNetwork(pluginId, 'skipped');
  const reason = getProviderDegradeReason(pluginId) || 'degraded';
  return {
    integrationId: pluginId,
    status: 'error',
    error: 'Provider temporarily degraded',
    errorKey: 'errorProviderDegraded',
    errorVars: { reason },
  };
}

export async function readEnabledMap(): Promise<Record<string, boolean>> {
  const data = await storageGet([INTEGRATION_ENABLED_KEY, INTEGRATION_ENABLED_KEY_LEGACY]);
  return normalizeIntegrationEnabledMap(resolveIntegrationEnabledRaw(data));
}

export async function resolveLookupSettings(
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
export async function resolveDetectedForPeers(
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

function composePeerSignal(
  scanSignal: AbortSignal | undefined,
  peerTimeoutMs: number = PEER_LOOKUP_TIMEOUT_MS,
): { signal: AbortSignal; dispose: () => void; abortTimeout: () => void } {
  const ms =
    typeof peerTimeoutMs === 'number' && Number.isFinite(peerTimeoutMs) && peerTimeoutMs > 0
      ? peerTimeoutMs
      : PEER_LOOKUP_TIMEOUT_MS;
  const peerAc = new AbortController();
  const timer = setTimeout(() => {
    const err = new Error('Peer lookup timed out');
    err.name = 'TimeoutError';
    peerAc.abort(err);
  }, ms);
  const dispose = () => clearTimeout(timer);
  const abortTimeout = () => {
    dispose();
    if (!peerAc.signal.aborted) {
      const err = new Error('Peer lookup timed out');
      err.name = 'TimeoutError';
      peerAc.abort(err);
    }
  };
  if (!scanSignal) {
    return { signal: peerAc.signal, dispose, abortTimeout };
  }
  return { signal: AbortSignal.any([scanSignal, peerAc.signal]), dispose, abortTimeout };
}

function peerLookupTimeoutMs(
  pluginId: string,
  ctx: LookupContext,
): number {
  // VT URL submit+poll can run ~160s; default 45s bulkhead would false-timeout.
  if (pluginId === 'vt' && ctx.vt?.skipPolling !== true) {
    return VT_PEER_LOOKUP_TIMEOUT_MS;
  }
  if (pluginId === 'vt' && ctx.vt?.skipExtras) {
    // Batch: one request per line, but its turn may be a whole interval away.
    const pace = getRateLimitConfig().vt;
    return PEER_LOOKUP_TIMEOUT_MS + (pace?.enabled ? pace.intervalMs : 0);
  }
  return PEER_LOOKUP_TIMEOUT_MS;
}

export async function runPluginLookup(
  plugin: { id: string; lookup: (ctx: LookupContext) => Promise<IntegrationLookupResult> },
  ctx: LookupContext,
  onPartial?: (result: IntegrationLookupResult) => void,
): Promise<IntegrationLookupResult> {
  if (ctx.signal?.aborted) throw ctx.signal.reason;
  const timeoutMs = peerLookupTimeoutMs(plugin.id, ctx);
  const { signal, dispose, abortTimeout } = composePeerSignal(ctx.signal, timeoutMs);
  const priority =
    typeof ctx.settings?.throttlePriority === 'number' &&
    Number.isFinite(ctx.settings.throttlePriority)
      ? (ctx.settings.throttlePriority as number)
      : undefined;
  if (priority != null) {
    bindThrottlePriority(signal, priority);
  }
  const peerCtx: LookupContext = { ...ctx, signal, deadlineAt: Date.now() + timeoutMs, onPartial };
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeoutResult = new Promise<IntegrationLookupResult>((resolve) => {
    timeoutId = setTimeout(() => {
      timeoutId = null;
      // Abort in-flight lookup (cooperative plugins) before settling the race.
      // No health mark here: this deadline also covers local rate-limit queueing
      // and retry back-off, so it is not evidence of a provider outage. Upstream
      // timeouts are recorded by the HTTP layer (recordProviderFailure).
      abortTimeout();
      resolve({
        integrationId: plugin.id,
        status: 'error',
        error: 'Peer lookup timed out',
        errorKey: 'errorPeerTimeout',
      });
    }, timeoutMs);
  });
  // Supervise lookup so a late reject after race-win is never unhandled.
  const lookupP = Promise.resolve().then(() => {
    if (ctx.signal?.aborted) throw ctx.signal.reason;
    return plugin.lookup(peerCtx);
  }  ).then(
    (result) => result,
    (reason: unknown) => {
      // Soft-settle on abort: the `aborted` race arm owns AbortError propagation.
      // Rethrowing here after race settlement becomes an unhandled rejection.
      if (ctx.signal?.aborted) {
        return {
          integrationId: plugin.id,
          status: 'error' as const,
          ...toLookupError(reason),
        };
      }
      const timeoutReason =
        signal.reason && isLookupTimeoutError(signal.reason) ? signal.reason : reason;
      return {
        integrationId: plugin.id,
        status: 'error' as const,
        ...toLookupError(timeoutReason),
      };
    },
  );
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    if (!ctx.signal) return;
    onAbort = () => reject(ctx.signal!.reason);
    ctx.signal.addEventListener('abort', onAbort, { once: true });
    if (ctx.signal.aborted) onAbort();
  });
  try {
    return await Promise.race([lookupP, timeoutResult, aborted]);
  } finally {
    if (onAbort) ctx.signal?.removeEventListener('abort', onAbort);
    if (timeoutId != null) {
      clearTimeout(timeoutId);
    }
    dispose();
  }
}

export async function runPeerLookups(
  detected: DetectedIoc,
  opts: FanOutOptions = {},
): Promise<ScanResult> {
  const enabled = opts.enabledMap ?? (await readEnabledMap());
  const phase: FanOutPhase = opts.phase ?? 'sync';
  const skip = new Set(opts.skipIntegrationIds ?? []);
  const settings = await resolveLookupSettings(detected, opts);
  if (opts.throttlePriority != null) {
    settings.throttlePriority = opts.throttlePriority;
  }
  const resolved = await resolveDetectedForPeers(detected, settings);

  const plugins = getPluginsForKind(resolved.kind, { phase }).filter((p) => {
    if (skip.has(p.id)) {
      return false;
    }
    if (enabled[p.id] === false) {
      return false;
    }
    if (shouldSkipDegradedProvider(p.id, opts)) {
      return false;
    }
    return true;
  });

  const ctx: LookupContext = {
    detected: resolved,
    signal: opts.signal,
    vt: {
      skipExtras: opts.skipExtras,
      skipPolling: opts.skipPolling,
    },
    settings,
  };

  const settled = await Promise.allSettled(plugins.map((p) => runPluginLookup(p, ctx)));
  const lookups: IntegrationLookupResult[] = settled.map((row, i) => {
    const id = plugins[i]!.id;
    if (row.status === 'fulfilled') {
      return row.value;
    }
    // Yalnız gerçek abort — AbortError adı tek başına tüm fan-out'u düşürmez
    if (opts.signal?.aborted) {
      throw row.reason;
    }
    const mapped = toLookupError(row.reason);
    return {
      integrationId: id,
      status: 'error' as const,
      ...mapped,
    };
  });

  // Disabled / degraded peer'ları faz (sync/async) fark etmeksizin damgala — UI/Phase B için.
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
      continue;
    }
    if (shouldSkipDegradedProvider(p.id, opts)) {
      lookups.push(degradedLookupStamp(p.id));
    }
  }

  return mergeIntegrationLookups(resolved.value, resolved.kind, lookups);
}

export type PeerStreamProgress = {
  accumulated: ScanResult;
  /** Empty when no peer completed: the initial snapshot, or an early partial result. */
  completedId: string;
  pendingIds: string[];
};

/**
 * Tüm enabled peer'ları (phase=all) paralel başlatır; her biri bitince onPeerComplete çağırır.
 * Disabled peer'lar lookup öncesi damgalanır. Son biriken ScanResult döner.
 */
export async function runPeerLookupsStreaming(
  detected: DetectedIoc,
  opts: Omit<FanOutOptions, 'phase'> = {},
  onPeerComplete?: (progress: PeerStreamProgress) => void | Promise<void>,
): Promise<ScanResult> {
  const enabled = opts.enabledMap ?? (await readEnabledMap());
  const skip = new Set(opts.skipIntegrationIds ?? []);
  const settings = await resolveLookupSettings(detected, opts);
  if (opts.throttlePriority != null) {
    settings.throttlePriority = opts.throttlePriority;
  }
  const resolved = await resolveDetectedForPeers(detected, settings);

  const plugins = getPluginsForKind(resolved.kind, { phase: 'all' }).filter((p) => {
    if (skip.has(p.id)) {
      return false;
    }
    if (enabled[p.id] === false) {
      return false;
    }
    if (shouldSkipDegradedProvider(p.id, opts)) {
      return false;
    }
    return true;
  });

  const initialLookups: IntegrationLookupResult[] = [];
  for (const p of getPlugins()) {
    if (!(p.capabilities.iocKinds as string[]).includes(resolved.kind)) {
      continue;
    }
    if (skip.has(p.id)) {
      continue;
    }
    if (enabled[p.id] === false) {
      initialLookups.push({ integrationId: p.id, status: 'disabled' });
      continue;
    }
    if (shouldSkipDegradedProvider(p.id, opts)) {
      initialLookups.push(degradedLookupStamp(p.id));
    }
  }

  // Pending peer'lar bitmeden errorNoProvider basma — yalnız disabled damgalarıyla nötr kabuk.
  const initialById: Record<string, IntegrationLookupResult> = {};
  for (const row of initialLookups) {
    initialById[row.integrationId] = row;
  }
  let accumulated: ScanResult = {
    ok: true,
    ioc: resolved.value,
    iocKind: resolved.kind,
    ts: Date.now(),
    byIntegration: initialById,
  };

  if (plugins.length === 0) {
    // Hiç çalışacak peer yok → terminal provider hatası
    return mergeIntegrationLookups(resolved.value, resolved.kind, initialLookups);
  }

  const pending = new Set(plugins.map((p) => p.id));
  const ctx: LookupContext = {
    detected: resolved,
    signal: opts.signal,
    vt: {
      skipExtras: opts.skipExtras,
      skipPolling: opts.skipPolling,
    },
    settings,
  };

  // Initial pending snapshot so UI can show peer cards before first completion
  if (onPeerComplete && pending.size > 0) {
    try {
      await onPeerComplete({
        accumulated,
        completedId: '',
        pendingIds: [...pending],
      });
    } catch (err) {
      logBackgroundError('scan:fanOut:initialProgress', err);
    }
  }

  // Merge sırası tek zincirde; notify ayrı zincirde — yavaş notify merge'ü bloklamaz
  let mergeChain: Promise<void> = Promise.resolve();
  let notifyChain: Promise<void> = Promise.resolve();
  const applyPeerResult = (lookup: IntegrationLookupResult): Promise<void> => {
    mergeChain = mergeChain.then(() => {
      pending.delete(lookup.integrationId);
      const single = mergeIntegrationLookups(resolved.value, resolved.kind, [lookup]);
      accumulated = mergeScanResults(accumulated, single);
      const progress: PeerStreamProgress = {
        accumulated,
        completedId: lookup.integrationId,
        pendingIds: [...pending],
      };
      if (onPeerComplete) {
        notifyChain = notifyChain
          .then(() => Promise.resolve(onPeerComplete(progress)))
          .catch((err) => {
            logBackgroundError('scan:fanOut:notify', err);
          });
      }
    });
    return mergeChain;
  };

  // Early verdict of a peer that is still enriching: shown now, but the peer stays in
  // `pendingIds` so the stream does not turn final before its complete result.
  const applyPartialResult = (lookup: IntegrationLookupResult): void => {
    mergeChain = mergeChain.then(() => {
      if (!onPeerComplete || opts.signal?.aborted || !pending.has(lookup.integrationId)) {
        return;
      }
      const single = mergeIntegrationLookups(resolved.value, resolved.kind, [lookup]);
      accumulated = mergeScanResults(accumulated, single);
      const progress: PeerStreamProgress = {
        accumulated,
        completedId: '',
        pendingIds: [...pending],
      };
      notifyChain = notifyChain
        .then(() => Promise.resolve(onPeerComplete(progress)))
        .catch((err) => {
          logBackgroundError('scan:fanOut:notifyPartial', err);
        });
    });
  };

  await Promise.all(
    plugins.map(async (p) => {
      const lookup = await runPluginLookup(p, ctx, applyPartialResult);
      await applyPeerResult(lookup);
    }),
  );
  await notifyChain.catch((err) => {
    logBackgroundError('scan:fanOut:notifyFinal', err);
  });

  if (opts.signal?.aborted) {
    const err = new Error('Scan aborted');
    err.name = 'AbortError';
    throw err;
  }

  return accumulated;
}
