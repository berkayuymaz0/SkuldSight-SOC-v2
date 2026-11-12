// Tarama yan etkileri — history, analytics, context-menu bildirimleri.
// Phase B (async peers) orchestrator sahipliğindedir; bu modül yalnız persist.

import { detectIoc } from '@/core/ioc/detect';
import { toLookupError } from '@/core/integrations/provider-error';
import {
  analyticsEntryFromPayload,
  persistSingleScanSuccess,
  recordScanStat,
} from '@/services/analytics';
import {
  appendScanEvent,
  buildScanEventFromPayload,
} from '@/services/scan-events';
import {
  runScanPrepared,
  runScanPreparedStreaming,
  type ScanOptions,
  type ScanRunResult,
  type ScanStreamProgress,
} from './orchestrator';
import {
  isContextMenuScanSource,
  isExternalScanPersistSource,
  notifyContextMenuScanOutcome,
  persistContextScanResult,
} from '@/services/settings/uimode';
import { normalizeIocInput } from '@/shared/core';
import { logBackgroundError } from '@/shared/log-background-error';
import { finalizePendingOnUserCancel } from '@/shared/scan/finalize-pending-payload';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import {
  clearScanSessionIntent,
  writeScanSessionIntent,
} from '@/shared/scan/session-intent';

export type ScanSource = 'popup' | 'content' | 'context' | 'batch';

export interface ScanSideEffectOptions extends ScanOptions {
  skipRecent?: boolean;
  skipAnalytics?: boolean;
  /** Persist/analytics atlanır (port streaming persist'i kendisi yönetir). */
  skipPersist?: boolean;
}

async function recordScanEventSafe(
  result: ScanRunResult,
  source: ScanSource,
  startedAt?: number,
): Promise<void> {
  try {
    const event = buildScanEventFromPayload(result, { source, startedAt });
    if (event) {
      await appendScanEvent(event);
    }
  } catch (err) {
    logBackgroundError('scan:appendEvent', err);
  }
}

async function persistScanOutcome(
  result: ScanRunResult,
  source: ScanSource,
  detectedValue: string,
  scanOpts: ScanSideEffectOptions,
  startedAt?: number,
): Promise<void> {
  if (scanOpts.skipPersist || scanOpts.signal?.aborted) {
    return;
  }

  if (
    result.ok &&
    source !== 'batch' &&
    scanOpts.skipRecent !== true &&
    scanOpts.skipAnalytics !== true
  ) {
    if (scanOpts.signal?.aborted) {
      return;
    }
    await persistSingleScanSuccess(result);
  } else if (result.ok && scanOpts.skipAnalytics !== true) {
    if (scanOpts.signal?.aborted) {
      return;
    }
    await recordScanStat(analyticsEntryFromPayload(result));
  }

  // Event log: başarılı + hatalı (batch hariç — ports toplu yazar)
  if (source !== 'batch' && scanOpts.skipAnalytics !== true) {
    await recordScanEventSafe(result, source, startedAt);
  }

  if (scanOpts.signal?.aborted) {
    return;
  }

  if (isExternalScanPersistSource(source)) {
    await persistContextScanResult(result, detectedValue);
  }
  if (isContextMenuScanSource(source)) {
    await notifyContextMenuScanOutcome(result);
  }
}

/**
 * Streaming final sonrası history/context güncellemesi.
 * Analytics sayaçlarını tekrar artırmaz — yalnız recent/context yazar.
 * Event log burada yazılır (batch hariç).
 */
export async function persistFinalScanResult(
  result: ScanRunResult,
  source: ScanSource,
  opts: Pick<ScanSideEffectOptions, 'signal' | 'skipRecent' | 'skipAnalytics'> & {
    startedAt?: number;
  } = {},
): Promise<void> {
  if (opts.signal?.aborted) {
    return;
  }

  // Event log fire-and-forget so final UI emit is not blocked on storage RMW.
  const shouldRecordEvent =
    source !== 'batch' && opts.skipAnalytics !== true;

  const ioc = String(result.ioc ?? '').trim();

  // Hatalı taramalar da event log'a girer (batch ports tarafında toplanır).
  // Context sticky'deki pending peer state'i temizlemek için !ok final da yazılır.
  if (!result.ok) {
    if (shouldRecordEvent) {
      void recordScanEventSafe(result, source, opts.startedAt);
    }
    if ((isExternalScanPersistSource(source) || source === 'popup') && ioc) {
      await persistContextScanResult(result, ioc);
    }
    return;
  }

  try {
    if (source !== 'batch' && opts.skipRecent !== true) {
      await persistSingleScanSuccess(result);
    }
  } finally {
    // History quota/failure must not leave the side panel displaying a pending result.
    if (shouldRecordEvent) {
      void recordScanEventSafe(result, source, opts.startedAt);
    }
    if ((isExternalScanPersistSource(source) || source === 'popup') && ioc) {
      await persistContextScanResult(result, ioc);
    }
    if (isContextMenuScanSource(source)) {
      await notifyContextMenuScanOutcome(result);
    }
  }
}

/** Partial sonuçları side panel storage köprüsüne yazar (history yok). */
export async function persistPartialScanResult(
  result: ScanRunResult,
  source: ScanSource,
  opts: Pick<ScanSideEffectOptions, 'signal'> = {},
): Promise<void> {
  if (opts.signal?.aborted) {
    return;
  }
  if (source !== 'content' && source !== 'popup') {
    return;
  }
  const ioc = String(result.ioc ?? '').trim();
  if (!ioc && !result.ok) {
    return;
  }
  await persistContextScanResult(result, ioc || String(result.ioc ?? ''));
}

export async function runScanWithSideEffects(
  prepared: string,
  source: ScanSource,
  scanOpts: ScanSideEffectOptions = {},
): Promise<ScanRunResult> {
  const startedAt = Date.now();
  const detected = detectIoc(prepared);
  if (detected.kind === 'unknown') {
    const errPayload: ScanRunResult = {
      ok: false,
      errorKey: 'errorEmptyIoc',
      error: 'Could not classify IoC. Enter a valid IP, domain, URL, or file hash.',
    };
    try {
      if (isExternalScanPersistSource(source)) {
        await persistContextScanResult(errPayload, prepared);
      }
      if (isContextMenuScanSource(source)) {
        await notifyContextMenuScanOutcome(errPayload);
      }
    } catch (err) {
      logBackgroundError('scan:persistOutcome', err);
    }
    return errPayload;
  }

  const result = await runScanPrepared(prepared, {
    ...scanOpts,
    useBatchQueue: source === 'batch' || scanOpts.useBatchQueue === true,
    scanQueueLane: source === 'content' ? 'content' : 'ui',
  });

  if (scanOpts.signal?.aborted) {
    return result;
  }

  try {
    await persistScanOutcome(result, source, detected.value, scanOpts, startedAt);
  } catch (err) {
    logBackgroundError('scan:persistOutcome', err);
    if (result.ok) {
      return { ...result, persistError: true };
    }
  }
  return result;
}

export async function handleScanInputWithSource(
  raw: string,
  source: ScanSource,
  opts: ScanSideEffectOptions = {},
): Promise<ScanRunResult> {
  const prepared = opts.stripNoise ? normalizeIocInput(raw) : String(raw ?? '').trim();
  return runScanWithSideEffects(prepared, source, opts);
}

/**
 * Per-peer streaming tarama — her partial'ta onProgress; history yalnız final'da.
 */
export async function handleScanInputStreaming(
  raw: string,
  source: ScanSource,
  opts: ScanSideEffectOptions = {},
  onProgress?: (progress: ScanStreamProgress) => void | Promise<void>,
): Promise<ScanRunResult> {
  const prepared = opts.stripNoise ? normalizeIocInput(raw) : String(raw ?? '').trim();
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

  let sawFinalProgress = false;
  let partialPersistChain: Promise<void> = Promise.resolve();
  let persistFailed = false;
  const startedAt = Date.now();
  void writeScanSessionIntent({
    ioc: prepared,
    source,
    startedAt,
  }).catch((err) => {
    logBackgroundError('scan:sessionIntent', err);
  });

  async function persistFinalBeforeEmit(result: ScanRunResult): Promise<ScanRunResult> {
    if (opts.skipPersist || opts.signal?.aborted) {
      return result;
    }
    await partialPersistChain;
    try {
      await persistFinalScanResult(result, source, { ...opts, startedAt });
      return result;
    } catch (err) {
      logBackgroundError('scan:persistFinal', err);
      if (result.ok) {
        persistFailed = true;
        return { ...result, persistError: true };
      }
      return result;
    }
  }

  let lastPartialForAbort: ScanRunResult | null = null;

  async function finalizeContextOnAbort(partial: ScanRunResult | null | undefined): Promise<void> {
    await partialPersistChain;
    if (
      !opts.skipPersist &&
      (source === 'popup' || source === 'content') &&
      partial &&
      hasAnyPendingPeer(partial)
    ) {
      try {
        const terminal = finalizePendingOnUserCancel(partial);
        const ioc = String(terminal.ioc ?? prepared).trim();
        if (ioc) {
          await persistContextScanResult(terminal, ioc);
        }
      } catch (err) {
        logBackgroundError('scan:abortFinalize', err);
      }
    }
    void clearScanSessionIntent();
  }

  let result: ScanRunResult;
  try {
    result = await runScanPreparedStreaming(
      prepared,
      {
        ...opts,
        useBatchQueue: source === 'batch' || opts.useBatchQueue === true,
        scanQueueLane: source === 'content' ? 'content' : 'ui',
      },
      async (progress) => {
        if (opts.signal?.aborted) {
          return;
        }
        if (progress.phase === 'final') {
          sawFinalProgress = true;
          const emitted = await persistFinalBeforeEmit(progress.result);
          if (onProgress) {
            await onProgress({
              ...progress,
              result: emitted,
              pendingPeers: [],
            });
          }
          return;
        }
        lastPartialForAbort = progress.result;
        if (!opts.skipPersist) {
          // Serialize partial writes so a late partial cannot overwrite final
          partialPersistChain = partialPersistChain
            .then(() => persistPartialScanResult(progress.result, source, opts))
            .catch((err) => {
              logBackgroundError('scan:persistPartial', err);
            });
        }
        if (onProgress) {
          await onProgress(progress);
        }
      },
    );
  } catch (err) {
    // Fan-out / orchestrator throw on abort — still terminalize sticky pending peers.
    if (opts.signal?.aborted) {
      await finalizeContextOnAbort(lastPartialForAbort);
      throw err;
    }
    throw err;
  }

  if (opts.signal?.aborted) {
    // Drain in-flight partial persists so a late write cannot clobber a newer scan.
    await finalizeContextOnAbort(result ?? lastPartialForAbort);
    return result;
  }

  // Cache hit / sıfır peer: onProgress final kaçırılmış olabilir
  if (!sawFinalProgress) {
    const emitted = await persistFinalBeforeEmit({
      ...result,
      pendingPeers: [],
      asyncPeersPending: false,
    });
    if (onProgress) {
      await onProgress({
        result: emitted,
        phase: 'final',
        pendingPeers: [],
      });
    }
    void clearScanSessionIntent();
    return persistFailed || emitted.persistError ? { ...emitted, persistError: true } : emitted;
  }

  void clearScanSessionIntent();
  return persistFailed ? { ...result, persistError: true } : result;
}

export function scanErrorResult(err: unknown): ScanRunResult {
  const mapped = toLookupError(err, 'Scan failed');
  return {
    ok: false,
    error: mapped.error,
    errorKey: mapped.errorKey || 'errorScanFailed',
    errorVars: mapped.errorVars ?? {},
  };
}
