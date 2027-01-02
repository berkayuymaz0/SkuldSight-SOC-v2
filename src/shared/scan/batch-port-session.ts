// Thin chrome.runtime.connect wrapper — popup vt-batch oturumu (Zod-validated messages).

import { safeParseBatchPortMessage } from '@/core/schemas/scan-port-wire';
import type {
  BatchDoneMessage,
  BatchErrorMessage,
  BatchLineMessage,
  BatchWaitMessage,
} from '@/core/schemas/scan-port-wire';
import { logBackgroundError } from '@/shared/log-background-error';

export type BatchPortMessage = BatchLineMessage | BatchWaitMessage | BatchDoneMessage | BatchErrorMessage;

export type CreateBatchScanPortSessionOptions = {
  isStale?: () => boolean;
  onMessage: (msg: BatchPortMessage) => void;
  onDisconnect?: () => void;
  /** Invalid wire payload (Zod fail) — treat like interrupt so UI does not stick loading. */
  onInvalidMessage?: (raw: unknown) => void;
};

export type BatchScanPortSession = {
  port: chrome.runtime.Port;
  postBatch: (msg: {
    lines: string[];
    stripNoise?: boolean;
    batchUseAbuse?: boolean;
    batchId?: string;
    fileName?: string;
  }) => void;
  finish: () => void;
};

export function createBatchScanPortSession(
  opts: CreateBatchScanPortSessionOptions,
): BatchScanPortSession {
  const port = chrome.runtime.connect({ name: 'vt-batch' });
  let finished = false;

  function finish(): void {
    finished = true;
    try {
      port.disconnect();
    } catch {
      // Port may already be gone.
    }
  }

  port.onMessage.addListener((raw: unknown) => {
    if (finished || opts.isStale?.()) {
      return;
    }
    const parsed = safeParseBatchPortMessage(raw);
    if (!parsed.success) {
      console.error('[SkuldSight:ports:vt-batch:wire]', 'invalid_batch_message');
      opts.onInvalidMessage?.(raw);
      finish();
      return;
    }
    opts.onMessage(parsed.data);
  });

  port.onDisconnect.addListener(() => {
    const detail = chrome.runtime.lastError?.message;
    if (detail) {
      console.error('[SkuldSight:ports:vt-batch:disconnect]', detail);
    }
    if (finished || opts.isStale?.()) {
      return;
    }
    opts.onDisconnect?.();
    finished = true;
  });

  return {
    port,
    postBatch(msg) {
      try {
        port.postMessage({
          type: 'SCAN_BATCH',
          lines: msg.lines,
          stripNoise: msg.stripNoise,
          batchUseAbuse: msg.batchUseAbuse,
          batchId: msg.batchId,
          fileName: msg.fileName?.slice(0, 220),
        });
      } catch (err) {
        logBackgroundError('ports:vt-batch:postBatch', err);
        if (finished || opts.isStale?.()) {
          return;
        }
        opts.onDisconnect?.();
        finish();
      }
    },
    finish,
  };
}
