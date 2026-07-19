// Peer fan-out orchestrator — IoC tespit + kuyruk + bağımsız entegrasyon lookup.

import type { DetectedIoc } from '@/core/ioc/detect';
import { detectIoc } from '@/core/ioc/detect';
import '@/services/integrations/register-all';
import { enqueueBatchScan, enqueueScan, queueDepth } from '@/services/rate-limiter/scan-queue';
import { normalizeIocInput } from '@/shared/core';

import { composePresentation, type ScanPresentation } from './compose';
import { readEnabledMap, runAsyncPeerLookups, runPeerLookups } from './fan-out';
import type { ScanPayload } from './payload';
import { loadScanPresetProfile } from './presets-runtime';
import type { ScanResult } from './result';
import {
  buildScanCacheKey,
  getCachedScanResult,
  setCachedScanResult,
} from './scan-cache';
import { presetToRuntimeFlags, type RuntimeFlags } from '@/shared/presets';
import { getPlugins } from '@/services/integrations/registry';

const SKIP_EXTRAS_FLAGS: RuntimeFlags = {
  relPreview: false,
  relSecondary: false,
  engineBreakdown: false,
  mitre: false,
};
export interface ScanOptions {
  skipExtras?: boolean;
  skipPolling?: boolean;
  /** Bu koşuda atlanacak peer id'leri (storage yazmaz; örn. batch without abuse). */
  skipIntegrationIds?: string[];
  stripNoise?: boolean;
  signal?: AbortSignal;
  bypassCache?: boolean;
  /** true: batch kuyruğu (concurrency 2); false/undefined: tekil (concurrency 1). */
  useBatchQueue?: boolean;
}

export interface ScanRunResult extends ScanPayload {
  queued?: boolean;
  queueAhead?: number;
  /** Canonical peer sonuçları. */
  scanResult?: ScanResult;
  presentation?: ScanPresentation;
}

function throwIfScanAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) {
    return;
  }
  const err = new Error('Scan aborted');
  err.name = 'AbortError';
  throw err;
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
    bypassCache: opts.bypassCache,
    phase: 'sync',
    skipIntegrationIds: opts.skipIntegrationIds,
    settings,
    enabledMap,
  });
}

/**
 * Peer fan-out + compose.
 * Flat alanlar legacy uyumu için spread edilir; canonical `scanResult` / `presentation` her zaman dolu.
 */
export async function scanIoc(
  detected: DetectedIoc,
  opts: ScanOptions = {},
): Promise<ScanRunResult> {
  const signal = opts.signal;
  throwIfScanAborted(signal);

  const skipExtras = !!opts.skipExtras;
  const presetProfile = skipExtras ? null : await loadScanPresetProfile(detected.kind);
  throwIfScanAborted(signal);
  const scanFlags = skipExtras ? SKIP_EXTRAS_FLAGS : presetToRuntimeFlags(presetProfile!);
  const lookupSettings = {
    scanPreset: presetProfile,
    scanFlags,
  };

  const enabledMap = await readEnabledMap();
  throwIfScanAborted(signal);

  const cacheKey = buildScanCacheKey(detected, presetProfile, opts, false, enabledMap);
  if (!opts.bypassCache) {
    const cached = getCachedScanResult(cacheKey);
    if (cached) {
      const presentation = composePresentation(cached);
      return {
        ...presentation.legacy,
        scanResult: cached,
        presentation,
      };
    }
  }

  const result = await scanIocResult(detected, opts, lookupSettings, enabledMap);
  const presentation = composePresentation(result);
  setCachedScanResult(cacheKey, result);
  return {
    ...presentation.legacy,
    scanResult: result,
    presentation,
  };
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
  const enqueue = scanOpts.useBatchQueue ? enqueueBatchScan : enqueueScan;
  const queueAhead = scanOpts.useBatchQueue ? 0 : queueDepth();
  const payload = await enqueue(
    () => {
      throwIfScanAborted(scanOpts.signal);
      return scanIoc(detected, scanOpts);
    },
    { signal: scanOpts.signal },
  );
  return {
    ...payload,
    queued: queueAhead > 0,
    queueAhead,
  };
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
  const enabled = await readEnabledMap();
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
  if (
    !(await needsAsyncPeerPhase(syncResult, opts)) ||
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
  const enabledMap = await readEnabledMap();
  const merged = await runAsyncPeerLookups(detected, syncResult.scanResult, {
    signal: opts.signal,
    skipExtras: opts.skipExtras,
    skipPolling: opts.skipPolling,
    bypassCache: opts.bypassCache,
    skipIntegrationIds: opts.skipIntegrationIds,
    enabledMap,
  });

  throwIfScanAborted(opts.signal);

  const presentation = composePresentation(merged);

  // Cache'i Phase B sonrası kanonik sonuçla güncelle
  const skipExtras = !!opts.skipExtras;
  const presetProfile = skipExtras ? null : await loadScanPresetProfile(detected.kind);
  const cacheKey = buildScanCacheKey(detected, presetProfile, opts, false, enabledMap);
  setCachedScanResult(cacheKey, merged);

  return {
    ...presentation.legacy,
    queued: syncResult.queued,
    queueAhead: syncResult.queueAhead,
    scanResult: merged,
    presentation,
  };
}
