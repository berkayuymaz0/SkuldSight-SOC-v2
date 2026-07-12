// runtime.onMessage üzerinden gelen tüm isteklerin merkezi kayıt noktası.

import { detectIoc } from '@/core/ioc/detect';
import {
  analyticsEntryFromPayload,
  persistSingleScanSuccess,
  recordScanStat,
} from '@/services/analytics';
import { getTotalQueueDepth, scanQueueDepth } from '@/services/rate-limiter';
import {
  runScanPrepared,
  type ScanOptions,
  type ScanRunResult,
} from '@/services/scan/orchestrator';
import { getContentSettings } from '@/services/storage';
import {
  isContextMenuScanSource,
  isExternalScanPersistSource,
  notifyContextMenuScanOutcome,
  persistContextScanResult,
} from '@/services/settings-uimode';
import { normalizeIocInput } from '@/shared/core';

import { registerFeedMessageHandlers } from './feed-message-handlers';
import { registerHistoryMessageHandlers } from './history-message-handlers';
import { registerMessageHandler } from './message-handler-registry';
import { registerScanMessageHandlers } from './scan-message-handlers';

export type ScanSource = 'popup' | 'content' | 'context' | 'batch';

export interface ScanSideEffectOptions extends ScanOptions {
  skipRecent?: boolean;
  skipAnalytics?: boolean;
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

  const result = await runScanPrepared(prepared, scanOpts);

  // Terk edilmiş / abort edilmiş taramalar history ve analytics yazmasın.
  if (scanOpts.signal?.aborted) {
    return result;
  }

  if (
    result.ok &&
    source !== 'batch' &&
    scanOpts.skipRecent !== true &&
    scanOpts.skipAnalytics !== true
  ) {
    // Persist öncesi tekrar kontrol (disconnect TOCTOU penceresini daraltır).
    if (scanOpts.signal?.aborted) {
      return result;
    }
    await persistSingleScanSuccess(result);
  } else if (result.ok && scanOpts.skipAnalytics !== true) {
    if (scanOpts.signal?.aborted) {
      return result;
    }
    await recordScanStat(analyticsEntryFromPayload(result));
  }

  if (scanOpts.signal?.aborted) {
    return result;
  }

  if (isExternalScanPersistSource(source)) {
    await persistContextScanResult(result, detected.value);
  }
  if (isContextMenuScanSource(source)) {
    await notifyContextMenuScanOutcome(result);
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

export function scanErrorResult(err: unknown): ScanRunResult {
  const e = err as { message?: string; errorKey?: string; errorVars?: Record<string, string> };
  return {
    ok: false,
    error: e?.message ? String(e.message) : 'Scan failed',
    errorKey: e?.errorKey ? String(e.errorKey) : '',
    errorVars: e?.errorVars ?? {},
  };
}

export function registerMessageHandlers(): void {
  registerMessageHandler('GET_CONTENT_SETTINGS', async () => {
    const settings = await getContentSettings();
    return { ok: true, settings };
  });

  registerMessageHandler('GET_QUEUE', async () => ({
    pending: scanQueueDepth() + getTotalQueueDepth(),
  }));

  registerFeedMessageHandlers(registerMessageHandler);
  registerHistoryMessageHandlers(registerMessageHandler);
  registerScanMessageHandlers(registerMessageHandler);
}
