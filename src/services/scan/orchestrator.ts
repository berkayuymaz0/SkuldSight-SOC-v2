// Peer fan-out orchestrator — IoC tespit + kuyruk + bağımsız entegrasyon lookup.

import type { DetectedIoc } from '@/core/ioc/detect';
import { detectIoc } from '@/core/ioc/detect';
import '@/services/integrations/register-all';
import { enqueueBatchScan, enqueueScan, queueDepth } from '@/services/rate-limiter/scan-queue';
import { normalizeIocInput } from '@/shared/core';
import { logBackgroundError } from '@/shared/log-background-error';
import { presetToRuntimeFlags, type RuntimeFlags, type ScanPresetKind } from '@/shared/presets';
import { getPlugins } from '@/services/integrations/registry';
import { storageGet } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/storage-keys';

import { isLegacyFlatBridgeEnabled } from '@/shared/scan/legacy-flat-bridge';
import { finalizePendingScanPayload } from '@/shared/scan/finalize-pending-payload';

import { composePresentation, type ScanPresentation } from './compose';
import type { ScanPresentationView } from '@/shared/scan/presentation';
import { readEnabledMap, runAsyncPeerLookups, runPeerLookups, runPeerLookupsStreaming } from './fan-out';
import type { ScanPayload } from './payload';
import { loadScanPresetProfile } from './presets-runtime';
import type { ScanResult } from './result';
import {
  buildScanCacheKey,
  getCachedScanResult,
  setCachedScanResult,
} from './scan-cache';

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

export interface ScanRunResult extends ScanPayload {
  queued?: boolean;
  queueAhead?: number;
  /** Canonical peer sonuçları — SW-internal (Phase B / cache). Wire'a gönderilmez (ADR-010). */
  scanResult?: ScanResult;
  /** Wire presentation view (no legacy/byIntegration). */
  presentation?: ScanPresentationView;
  /** Hâlâ çalışan peer id'leri (streaming partial). */
  pendingPeers?: string[];
  /** Geriye uyumluluk: pendingPeers.length > 0. */
  asyncPeersPending?: boolean;
  /** Non-streaming path: Phase B (async peer) denemesi hata fırlattı — peer sonucu eksik kalmış olabilir. */
  asyncPeersFailed?: boolean;
  /** History/analytics/context persist failed after an otherwise ok scan. */
  persistError?: boolean;
}

/** ScanRunResult minus SW-internal `scanResult` — safe to postMessage/sendMessage (ADR-010). */
export type WireScanRunResult = Omit<ScanRunResult, 'scanResult'>;

/** Strip SW-internal `scanResult` (byIntegration) before putting a ScanRunResult on the wire. */
export function toWireScanPayload(result: ScanRunResult): WireScanRunResult {
  const { scanResult: _scanResult, ...wire } = result;
  return wire;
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

/** Strip SW-internal fields before putting presentation on the wire. */
function toPresentationView(presentation: ScanPresentation): ScanPresentationView {
  return {
    ioc: presentation.ioc,
    iocKind: presentation.iocKind,
    ok: presentation.ok,
    cards: presentation.cards,
    ...(presentation.aggregateThreat
      ? { aggregateThreat: presentation.aggregateThreat }
      : {}),
    ...(presentation.error ? { error: presentation.error } : {}),
    ...(presentation.errorKey ? { errorKey: presentation.errorKey } : {}),
    ...(presentation.errorVars ? { errorVars: presentation.errorVars } : {}),
  };
}

function throwIfScanAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) {
    return;
  }
  const err = new Error('Scan aborted');
  err.name = 'AbortError';
  throw err;
}

/**
 * Wire DTO from canonical ScanResult.
 * Default (ADR-010): presentation + scanResult + minimal meta — no flat peer spread.
 * `LEGACY_FLAT_BRIDGE=1`: restore pre-B1 `...presentation.legacy` spread.
 */
function toRunResult(
  scanResult: ScanResult,
  extras?: Pick<ScanRunResult, 'queued' | 'queueAhead' | 'pendingPeers' | 'asyncPeersPending'>,
): ScanRunResult {
  const pendingPeers = extras?.pendingPeers ?? [];
  // Mid-stream: do not surface errorNoProvider while peers are still pending
  const suppressNoProvider =
    pendingPeers.length > 0 && scanResult.errorKey === 'errorNoProvider';
  const presentationSource = suppressNoProvider
    ? { ...scanResult, ok: true, error: undefined, errorKey: undefined, errorVars: undefined }
    : scanResult;
  const presentation = composePresentation(presentationSource, {
    pendingPeerIds: pendingPeers,
  });
  const wireError = suppressNoProvider ? undefined : scanResult.error;
  const wireErrorKey = suppressNoProvider ? undefined : scanResult.errorKey;
  const wireErrorVars = suppressNoProvider ? undefined : scanResult.errorVars;
  const wireOk = suppressNoProvider ? true : scanResult.ok;
  const wireBase: ScanPayload = isLegacyFlatBridgeEnabled()
    ? { ...presentation.legacy }
    : {
        ioc: scanResult.ioc,
        iocKind: scanResult.iocKind,
        ok: wireOk,
        ...(presentation.aggregateThreat
          ? { threatLevel: presentation.aggregateThreat as ScanPayload['threatLevel'] }
          : {}),
        ...(wireError ? { error: wireError } : {}),
        ...(wireErrorKey ? { errorKey: wireErrorKey } : {}),
        ...(wireErrorVars ? { errorVars: wireErrorVars } : {}),
      };
  return {
    ...wireBase,
    ok: isLegacyFlatBridgeEnabled() ? wireBase.ok : wireOk,
    queued: extras?.queued,
    queueAhead: extras?.queueAhead,
    scanResult,
    presentation: toPresentationView(presentation),
    pendingPeers,
    asyncPeersPending:
      extras?.asyncPeersPending ?? (pendingPeers.length > 0 ? true : undefined),
  };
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

export async function runScanPrepared(
  prepared: string,
  scanOpts: ScanOptions = {},
): Promise<ScanRunResult> {
  const detected = detectIoc(prepared);
  if (detected.kind === 'unknown') {
    return {
      ok: false,
      errorKey: 'errorEmptyIoc',
      error: 'Could not classify IoC. Enter a valid IP, domain, URL, or file hash.',
    };
  }

  throwIfScanAborted(scanOpts.signal);
  // Read once and thread through both phases — Phase B reuses it instead of a second storageGet.
  const enabledMap = scanOpts.enabledMap ?? (await readEnabledMap());
  const scanPreset =
    scanOpts.scanPreset !== undefined
      ? scanOpts.scanPreset
      : scanOpts.skipExtras
        ? null
        : await loadScanPresetProfile(detected.kind);
  const scanFullUrls = detected.kind === 'url'
    ? scanOpts.scanFullUrls ?? ((await storageGet([STORAGE_KEYS.scanFullUrls]))[STORAGE_KEYS.scanFullUrls] === true)
    : undefined;
  const effectiveOpts: ScanOptions = { ...scanOpts, enabledMap, scanPreset, scanFullUrls };
  throwIfScanAborted(effectiveOpts.signal);
  const lane = effectiveOpts.scanQueueLane === 'content' ? 'content' : 'ui';
  const enqueue = effectiveOpts.useBatchQueue
    ? enqueueBatchScan
    : <T>(fn: () => Promise<T>, opts?: { signal?: AbortSignal }) =>
        enqueueScan(fn, { ...opts, lane });
  const queueAhead = effectiveOpts.useBatchQueue ? 0 : queueDepth(lane);
  let payload = await enqueue(
    () => {
      throwIfScanAborted(effectiveOpts.signal);
      return scanIoc(detected, effectiveOpts);
    },
    { signal: effectiveOpts.signal },
  );
  payload = {
    ...payload,
    queued: queueAhead > 0,
    queueAhead,
  };

  // Phase B ownership: sync path; sync-only / skipAsyncPeers atlar.
  if (!effectiveOpts.skipAsyncPeers && payload.scanResult) {
    try {
      throwIfScanAborted(effectiveOpts.signal);
      payload = await completeAsyncScanPeers(payload, effectiveOpts);
    } catch (err) {
      if (effectiveOpts.signal?.aborted) {
        throw err;
      }
      logBackgroundError('scan:completeAsyncPeers', err);
      // Phase B başarısız oldu — bu non-streaming path'in tek denemesi (retry yok); pending
      // durumunu terminalize et (stuck spinner önle) ve çağırana Phase B'nin atlandığını bildir.
      payload = {
        ...finalizePendingScanPayload(payload),
        asyncPeersFailed: true,
      };
    }
  }

  return payload;
}

export async function handleScanInput(raw: string, scanOpts: ScanOptions = {}): Promise<ScanRunResult> {
  const prepared = scanOpts.stripNoise ? normalizeIocInput(raw) : String(raw ?? '').trim();
  return runScanPrepared(prepared, scanOpts);
}

/** Async peer slot'ları sync sonuçta henüz yok mu? */
export async function needsAsyncPeerPhase(
  result: ScanRunResult,
  opts: ScanOptions = {},
): Promise<boolean> {
  // result.ok değil scanResult — sync peer disabled/error iken Phase B (USOM) çalışmalı
  if (!result.scanResult || !result.ioc || !result.iocKind) {
    return false;
  }
  const kind = String(result.iocKind);
  const skip = new Set(opts.skipIntegrationIds ?? []);
  const enabled = opts.enabledMap ?? (await readEnabledMap());
  const asyncPlugins = getPlugins().filter(
    (p) =>
      p.capabilities.timing === 'async' &&
      !skip.has(p.id) &&
      enabled[p.id] !== false &&
      (p.capabilities.iocKinds as string[]).includes(kind),
  );
  if (asyncPlugins.length === 0) {
    return false;
  }
  return asyncPlugins.some((p) => {
    const row = result.scanResult!.byIntegration[p.id];
    return row == null;
  });
}

/**
 * Phase B: async peer'ları çalıştır, cache'i güncelle, final ScanRunResult döndür.
 */
export async function completeAsyncScanPeers(
  syncResult: ScanRunResult,
  opts: ScanOptions = {},
): Promise<ScanRunResult> {
  const enabledMap = opts.enabledMap ?? (await readEnabledMap());
  const phaseOpts: ScanOptions = { ...opts, enabledMap };
  if (
    !(await needsAsyncPeerPhase(syncResult, phaseOpts)) ||
    !syncResult.scanResult ||
    !syncResult.ioc ||
    !syncResult.iocKind
  ) {
    return syncResult;
  }

  const detected = {
    kind: syncResult.iocKind as DetectedIoc['kind'],
    value: syncResult.ioc,
  };
  const cacheContext = await prepareScanContext(detected, {
    ...opts, enabledMap, skipAsyncPeers: false,
  });
  const merged = await runAsyncPeerLookups(detected, syncResult.scanResult, {
    signal: opts.signal,
    skipExtras: opts.skipExtras,
    skipPolling: opts.skipPolling,
    skipIntegrationIds: opts.skipIntegrationIds,
    enabledMap,
    settings: cacheContext.lookupSettings,
  });

  throwIfScanAborted(opts.signal);

  // Use the key captured before network work; settings changes must invalidate late writes.
  setCachedScanResult(cacheContext.cacheKey, merged);

  return toRunResult(merged, {
    queued: syncResult.queued,
    queueAhead: syncResult.queueAhead,
  });
}

/**
 * Per-peer streaming fan-out: her peer bitince onProgress(partial); sonunda final + cache.
 */
export async function scanIocStreaming(
  detected: DetectedIoc,
  opts: ScanOptions = {},
  onProgress?: (progress: ScanStreamProgress) => void | Promise<void>,
): Promise<ScanRunResult> {
  // Default: async-included. Batch sync-only keeps skipAsyncPeers + expands skip ids.
  const skipIntegrationIds = resolveStreamingSkipIds(opts);
  const streamOpts: ScanOptions = {
    ...opts,
    skipIntegrationIds,
    skipAsyncPeers: opts.skipAsyncPeers === true,
  };
  const ctx = await prepareScanContext(detected, streamOpts);
  const signal = opts.signal;

  if (!opts.bypassCache) {
    const cached = getCachedScanResult(ctx.cacheKey);
    if (cached) {
      const result = toRunResult(cached, { pendingPeers: [], asyncPeersPending: false });
      if (onProgress) {
        await onProgress({ result, phase: 'final', pendingPeers: [] });
      }
      return result;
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
  const lane = scanOpts.scanQueueLane === 'content' ? 'content' : 'ui';
  const enqueue = scanOpts.useBatchQueue
    ? enqueueBatchScan
    : <T>(fn: () => Promise<T>, opts?: { signal?: AbortSignal }) =>
        enqueueScan(fn, { ...opts, lane });
  const queueAhead = scanOpts.useBatchQueue ? 0 : queueDepth(lane);
  const payload = await enqueue(
    () => {
      throwIfScanAborted(scanOpts.signal);
      return scanIocStreaming(detected, scanOpts, onProgress);
    },
    { signal: scanOpts.signal },
  );
  return {
    ...payload,
    queued: queueAhead > 0,
    queueAhead,
  };
}
