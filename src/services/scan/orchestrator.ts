// Peer fan-out orchestrator — IoC tespit + kuyruk + bağımsız entegrasyon lookup.

import type { DetectedIoc } from '@/core/ioc/detect';
import { detectIoc } from '@/core/ioc/detect';
import { ensurePluginsRegistered } from '@/services/integrations/register-all';
import { enqueueBatchScan, enqueueScan, queueDepth } from '@/services/rate-limiter/scan-queue';
import {
  batchThrottlePriority,
  interactiveThrottlePriority,
} from '@/services/rate-limiter';
import { presetToRuntimeFlags, type RuntimeFlags, type ScanPresetKind } from '@/shared/presets';
import { getPlugins } from '@/services/integrations/registry';
import { storageGet } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/storage-keys';

import { readEnabledMap, runPeerLookups, runPeerLookupsStreaming } from './fan-out';
import { loadScanPresetProfile } from './presets-runtime';
import type { ScanResult } from './result';
import {
  buildScanCacheKey,
  getCachedScanResult,
  setCachedScanResult,
} from './scan-cache';
import { toRunResult, type ScanRunResult } from './wire';

export type { ScanRunResult, WireScanRunResult } from './wire';
export { toWireScanPayload } from './wire';

const SKIP_EXTRAS_FLAGS: RuntimeFlags = {
  relPreview: false,
  relSecondary: false,
  engineBreakdown: false,
  mitre: false,
};

export interface ScanOptions {
  /** Internal URL privacy snapshot shared by cache identity and provider requests. */
  scanFullUrls?: boolean;
  skipExtras?: boolean;
  skipPolling?: boolean;
  /** Bu koşuda atlanacak peer id'leri (storage yazmaz; örn. batch without abuse). */
  skipIntegrationIds?: string[];
  stripNoise?: boolean;
  signal?: AbortSignal;
  bypassCache?: boolean;
  /**
   * Skip provider-health degrade short-circuit. Defaults to bypassCache for
   * backward compat when unset; prefer explicit policy.ignoreProviderHealth.
   */
  ignoreProviderHealth?: boolean;
  /** true: batch kuyruğu (concurrency 2); false/undefined: tekil (concurrency 1). */
  useBatchQueue?: boolean;
  /** Tekil şerit — content vs UI. Batch için yok sayılır. Varsayılan: `ui`. */
  scanQueueLane?: 'content' | 'ui';
  /**
   * true: Phase B (async peer) çalıştırma — sync-only / BatchFast / reanalyze.
   * Orchestrator sahipliğinde; streaming path bunu kullanmaz.
   */
  skipAsyncPeers?: boolean;
  /** Pre-read enabled map — avoids N+1 storage IPC in Phase B. */
  enabledMap?: Record<string, boolean>;
  /** Pre-read scan preset — avoids a second storage IPC in Phase B cache key. */
  scanPreset?: ScanPresetKind | null;
}

export type ScanStreamProgress = {
  result: ScanRunResult;
  phase: 'partial' | 'final';
  pendingPeers: string[];
  completedId?: string;
};

export type PreparedScanContext = {
  lookupSettings: {
    scanPreset: ScanPresetKind | null;
    scanFlags: RuntimeFlags;
    scanFullUrls?: boolean;
  };
  enabledMap: Record<string, boolean>;
  cacheKey: string;
};

function throwIfScanAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) {
    return;
  }
  const err = new Error('Scan aborted');
  err.name = 'AbortError';
  throw err;
}

/** Expand skipAsyncPeers into skipIntegrationIds for streaming fan-out (batch sync-only parity). */
function resolveStreamingSkipIds(opts: ScanOptions): string[] | undefined {
  const skip = new Set(opts.skipIntegrationIds ?? []);
  if (opts.skipAsyncPeers) {
    for (const p of getPlugins()) {
      if (p.capabilities.timing === 'async') {
        skip.add(p.id);
      }
    }
  }
  return skip.size > 0 ? [...skip] : undefined;
}

/**
 * scanIoc / scanIocStreaming ortak preamble: preset, flags, enabledMap, cacheKey.
 */
export async function prepareScanContext(
  detected: DetectedIoc,
  opts: ScanOptions = {},
): Promise<PreparedScanContext> {
  ensurePluginsRegistered();
  const signal = opts.signal;
  throwIfScanAborted(signal);

  const skipExtras = !!opts.skipExtras;
  const presetProfile = skipExtras
    ? null
    : opts.scanPreset !== undefined
      ? opts.scanPreset
      : await loadScanPresetProfile(detected.kind);
  throwIfScanAborted(signal);
  const scanFlags = skipExtras ? SKIP_EXTRAS_FLAGS : presetToRuntimeFlags(presetProfile!);
  const scanFullUrls = detected.kind === 'url'
    ? opts.scanFullUrls ?? ((await storageGet([STORAGE_KEYS.scanFullUrls]))[STORAGE_KEYS.scanFullUrls] === true)
    : undefined;
  throwIfScanAborted(signal);
  const lookupSettings = {
    scanPreset: presetProfile,
    scanFlags,
    ...(scanFullUrls !== undefined ? { scanFullUrls } : {}),
  };

  // Orchestrator (runScanPrepared) may have already read this for Phase A+B reuse.
  const enabledMap = opts.enabledMap ?? (await readEnabledMap());
  throwIfScanAborted(signal);

  const cacheKey = buildScanCacheKey(detected, presetProfile, { ...opts, scanFullUrls }, enabledMap);
  return {
    lookupSettings,
    enabledMap,
    cacheKey,
  };
}

/** Canonical peer fan-out (Phase A: sync|either). */
export async function scanIocResult(
  detected: DetectedIoc,
  opts: ScanOptions = {},
  settings?: Record<string, unknown>,
  enabledMap?: Record<string, boolean>,
): Promise<ScanResult> {
  const signal = opts.signal;
  throwIfScanAborted(signal);

  return runPeerLookups(detected, {
    signal,
    skipExtras: !!opts.skipExtras,
    skipPolling: opts.skipPolling,
    phase: 'sync',
    skipIntegrationIds: opts.skipIntegrationIds,
    settings,
    enabledMap,
    ignoreProviderHealth: opts.ignoreProviderHealth ?? !!opts.bypassCache,
    throttlePriority: opts.useBatchQueue ? batchThrottlePriority() : interactiveThrottlePriority(),
  });
}

/**
 * Peer fan-out + compose (Phase A).
 * Wire via `toRunResult` (flat only when LEGACY_FLAT_BRIDGE).
 * Cache: sync-only (`skipAsyncPeers`) yazar; full path Phase B / streaming yazar.
 */
export async function scanIoc(
  detected: DetectedIoc,
  opts: ScanOptions = {},
): Promise<ScanRunResult> {
  const ctx = await prepareScanContext(detected, opts);

  if (!opts.bypassCache) {
    const cached = getCachedScanResult(ctx.cacheKey);
    if (cached) {
      return toRunResult(cached);
    }
  }

  const result = await scanIocResult(detected, opts, ctx.lookupSettings, ctx.enabledMap);
  // Incomplete Phase A'yı full (async=1) anahtarına yazma — Phase B / streaming yazar.
  if (opts.skipAsyncPeers) {
    setCachedScanResult(ctx.cacheKey, result);
  }
  return toRunResult(result);
}

/**
 * Per-peer streaming fan-out: her peer bitince onProgress(partial); sonunda final + cache.
 */
export async function scanIocStreaming(
  detected: DetectedIoc,
  opts: ScanOptions = {},
  onProgress?: (progress: ScanStreamProgress) => void | Promise<void>,
): Promise<ScanRunResult> {
  const streamOpts = toStreamingOptions(opts);
  const ctx = await prepareScanContext(detected, streamOpts);
  return scanIocStreamingWithContext(detected, streamOpts, ctx, onProgress);
}

/** Default: async-included. Batch sync-only keeps skipAsyncPeers + expands skip ids. */
function toStreamingOptions(opts: ScanOptions): ScanOptions {
  return {
    ...opts,
    skipIntegrationIds: resolveStreamingSkipIds(opts),
    skipAsyncPeers: opts.skipAsyncPeers === true,
  };
}

async function emitCachedFinal(
  cached: ScanResult,
  onProgress?: (progress: ScanStreamProgress) => void | Promise<void>,
): Promise<ScanRunResult> {
  const result = toRunResult(cached, { pendingPeers: [], asyncPeersPending: false });
  if (onProgress) {
    await onProgress({ result, phase: 'final', pendingPeers: [] });
  }
  return result;
}

async function scanIocStreamingWithContext(
  detected: DetectedIoc,
  opts: ScanOptions,
  ctx: PreparedScanContext,
  onProgress?: (progress: ScanStreamProgress) => void | Promise<void>,
  onFinalScan?: (scan: ScanResult) => void,
): Promise<ScanRunResult> {
  const signal = opts.signal;
  const skipIntegrationIds = opts.skipIntegrationIds;

  if (!opts.bypassCache) {
    const cached = getCachedScanResult(ctx.cacheKey);
    if (cached) {
      onFinalScan?.(cached);
      return emitCachedFinal(cached, onProgress);
    }
  }

  let emittedPeerFinal = false;
  const finalScan = await runPeerLookupsStreaming(
    detected,
    {
      signal,
      skipExtras: !!opts.skipExtras,
      skipPolling: opts.skipPolling,
      skipIntegrationIds,
      settings: ctx.lookupSettings,
      enabledMap: ctx.enabledMap,
      ignoreProviderHealth: opts.ignoreProviderHealth ?? !!opts.bypassCache,
      throttlePriority: opts.useBatchQueue ? batchThrottlePriority() : interactiveThrottlePriority(),
    },
    async ({ accumulated, completedId, pendingIds }) => {
      throwIfScanAborted(signal);
      const partial = toRunResult(accumulated, {
        pendingPeers: pendingIds,
        asyncPeersPending: pendingIds.length > 0,
      });
      if (onProgress) {
        const phase = pendingIds.length > 0 ? 'partial' : 'final';
        if (phase === 'final') {
          emittedPeerFinal = true;
        }
        await onProgress({
          result: partial,
          phase,
          pendingPeers: pendingIds,
          completedId,
        });
      }
    },
  );

  throwIfScanAborted(signal);
  setCachedScanResult(ctx.cacheKey, finalScan);
  onFinalScan?.(finalScan);
  const finalResult = toRunResult(finalScan, {
    pendingPeers: [],
    asyncPeersPending: false,
  });

  // Peer completion may already have emitted phase=final (including all-skipped).
  // Extra final only when no progress callback saw pendingIds.length === 0 (e.g. 0 plugins).
  if (!emittedPeerFinal && onProgress) {
    await onProgress({ result: finalResult, phase: 'final', pendingPeers: [] });
  }

  return finalResult;
}

export async function runScanPreparedStreaming(
  prepared: string,
  scanOpts: ScanOptions = {},
  onProgress?: (progress: ScanStreamProgress) => void | Promise<void>,
): Promise<ScanRunResult> {
  const detected = detectIoc(prepared);
  if (detected.kind === 'unknown') {
    const errPayload: ScanRunResult = {
      ok: false,
      errorKey: 'errorEmptyIoc',
      error: 'Could not classify IoC. Enter a valid IP, domain, URL, or file hash.',
    };
    if (onProgress) {
      await onProgress({ result: errPayload, phase: 'final', pendingPeers: [] });
    }
    return errPayload;
  }

  throwIfScanAborted(scanOpts.signal);
  const streamOpts = toStreamingOptions(scanOpts);
  // Prepared before the lane queue: a cache hit or an identical in-flight scan
  // must not wait behind an unrelated slow scan (VT bulkhead is 180 s).
  const ctx = await prepareScanContext(detected, streamOpts);

  const key = inflightKey(ctx, streamOpts);
  if (!streamOpts.bypassCache) {
    const cached = getCachedScanResult(ctx.cacheKey);
    if (cached) {
      return { ...(await emitCachedFinal(cached, onProgress)), queued: false, queueAhead: 0 };
    }
    // Look up and (below) register with no await in between, so two callers
    // finishing prepareScanContext back to back cannot both start a scan.
    const existing = inflightScans.get(key);
    if (existing) {
      const joined = await joinInflightScan(existing, streamOpts.signal, onProgress);
      if (joined) {
        return joined;
      }
    }
  }

  const lane = streamOpts.scanQueueLane === 'content' ? 'content' : 'ui';
  const enqueue = streamOpts.useBatchQueue
    ? enqueueBatchScan
    : <T>(fn: () => Promise<T>, opts?: { signal?: AbortSignal }) =>
        enqueueScan(fn, { ...opts, lane });
  const queueAhead = streamOpts.useBatchQueue ? 0 : queueDepth(lane);

  let resolveShared!: (scan: ScanResult) => void;
  let rejectShared!: (reason: unknown) => void;
  const shared = new Promise<ScanResult>((resolve, reject) => {
    resolveShared = resolve;
    rejectShared = reject;
  });
  shared.catch(() => {}); // joiners handle rejection; never an unhandled one
  inflightScans.set(key, shared);
  try {
    const payload = await enqueue(
      () => {
        throwIfScanAborted(streamOpts.signal);
        return scanIocStreamingWithContext(detected, streamOpts, ctx, onProgress, resolveShared);
      },
      { signal: streamOpts.signal },
    );
    return {
      ...payload,
      queued: queueAhead > 0,
      queueAhead,
    };
  } catch (err) {
    rejectShared(err);
    throw err;
  } finally {
    rejectShared(new Error('Scan ended without a result'));
    if (inflightScans.get(key) === shared) {
      inflightScans.delete(key);
    }
  }
}

/**
 * Scans in progress, by cache identity. A second identical request (popup +
 * hover, two tabs) waits for the first instead of spending provider quota
 * again. Forced rescans (`bypassCache`) never join but can be joined.
 */
const inflightScans = new Map<string, Promise<ScanResult>>();

function inflightKey(ctx: PreparedScanContext, opts: ScanOptions): string {
  const ignoreHealth = opts.ignoreProviderHealth ?? !!opts.bypassCache;
  return `${ctx.cacheKey}|health:${ignoreHealth ? '1' : '0'}`;
}

/**
 * Wait for an identical in-flight scan. Returns null when it failed for a
 * reason other than this caller's own abort (e.g. the owner's tab
 * closed) — the caller then runs its own scan.
 */
async function joinInflightScan(
  shared: Promise<ScanResult>,
  signal: AbortSignal | undefined,
  onProgress?: (progress: ScanStreamProgress) => void | Promise<void>,
): Promise<ScanRunResult | null> {
  let scan: ScanResult;
  try {
    scan = await raceAbort(shared, signal);
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return null;
  }
  throwIfScanAborted(signal);
  return { ...(await emitCachedFinal(scan, onProgress)), queued: false, queueAhead: 0 };
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) {
    return promise;
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      try {
        throwIfScanAborted(signal);
      } catch (err) {
        reject(err);
      }
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** Test helper — drop in-flight scan registrations. */
export function resetInflightScansForTests(): void {
  inflightScans.clear();
}
