// Tarama yan etkileri — history, analytics, context-menu bildirimleri.

import { detectIoc } from '@/core/ioc/detect';
import {
  analyticsEntryFromPayload,
  persistSingleScanSuccess,
  recordScanStat,
} from '@/services/analytics';
import {
  completeAsyncScanPeers,
  runScanPrepared,
  type ScanOptions,
  type ScanRunResult,
} from '@/services/scan/orchestrator';
import {
  isContextMenuScanSource,
  isExternalScanPersistSource,
  notifyContextMenuScanOutcome,
  persistContextScanResult,
} from '@/services/settings/uimode';
import { normalizeIocInput } from '@/shared/core';
import { logBackgroundError } from '@/shared/log-background-error';

export type ScanSource = 'popup' | 'content' | 'context' | 'batch';

export interface ScanSideEffectOptions extends ScanOptions {
  skipRecent?: boolean;
  skipAnalytics?: boolean;
  /**
   * true: yalnız Phase A (sync); Phase B ve persist çağıran sorumluluğunda
   * (vt-single port progressive UX).
   */
  deferAsyncPeers?: boolean;
  /** Batch vb. — async peer'ları hiç çalıştırma. */
  skipAsyncPeers?: boolean;
  /** Persist/analytics atlanır (port sync aşaması). */
  skipPersist?: boolean;
}

async function persistScanOutcome(
  result: ScanRunResult,
  source: ScanSource,
  detectedValue: string,
  scanOpts: ScanSideEffectOptions,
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
 * Phase B sonrası history/context güncellemesi (port final SCAN_RESULT).
 * Analytics sayaçlarını tekrar artırmaz — yalnız recent/context yazar.
 */
export async function persistFinalScanResult(
  result: ScanRunResult,
  source: ScanSource,
  opts: Pick<ScanSideEffectOptions, 'signal' | 'skipRecent'> = {},
): Promise<void> {
  if (!result.ok || opts.signal?.aborted) {
    return;
  }
  const ioc = String(result.ioc ?? '').trim();
  if (source !== 'batch' && opts.skipRecent !== true) {
    await persistSingleScanSuccess(result);
  }
  if (isExternalScanPersistSource(source) && ioc) {
    await persistContextScanResult(result, ioc);
  }
  if (isContextMenuScanSource(source)) {
    await notifyContextMenuScanOutcome(result);
  }
}

export async function runScanWithSideEffects(
  prepared: string,
  source: ScanSource,
  scanOpts: ScanSideEffectOptions = {},
): Promise<ScanRunResult> {
  const detected = detectIoc(prepared);
  if (detected.kind === 'unknown') {
    const errPayload: ScanRunResult = {
      ok: false,
      errorKey: 'errorEmptyIoc',
      error: 'Could not classify IoC. Enter a valid IP, domain, URL, or file hash.',
    };
    if (isExternalScanPersistSource(source)) {
      await persistContextScanResult(errPayload, prepared);
    }
    if (isContextMenuScanSource(source)) {
      await notifyContextMenuScanOutcome(errPayload);
    }
    return errPayload;
  }

  let result = await runScanPrepared(prepared, {
    ...scanOpts,
    useBatchQueue: source === 'batch' || scanOpts.useBatchQueue === true,
  });

  if (scanOpts.signal?.aborted) {
    return result;
  }

  // Context / mesaj yolu: Phase B burada; port defer, batch skip eder.
  // result.ok değil scanResult — sync peer fail/disabled iken async peer'lar yine çalışır.
  if (!scanOpts.deferAsyncPeers && !scanOpts.skipAsyncPeers && result.scanResult) {
    try {
      result = await completeAsyncScanPeers(result, scanOpts);
    } catch (err) {
      if (scanOpts.signal?.aborted) {
        throw err;
      }
      logBackgroundError('scan:completeAsyncPeers', err);
      // Sync sonuç korunur
    }
  }

  if (scanOpts.signal?.aborted) {
    return result;
  }

  await persistScanOutcome(result, source, detected.value, scanOpts);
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

export function scanErrorResult(err: unknown): ScanRunResult {
  const e = err as { message?: string; errorKey?: string; errorVars?: Record<string, string> };
  return {
    ok: false,
    error: e?.message ? String(e.message) : 'Scan failed',
    errorKey: e?.errorKey ? String(e.errorKey) : '',
    errorVars: e?.errorVars ?? {},
  };
}
