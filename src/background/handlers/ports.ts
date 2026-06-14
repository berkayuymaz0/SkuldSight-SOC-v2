// Uzun süreli port bağlantıları (vt-single, vt-batch).
// Popup ve content script'ten gelen tekli ve toplu tarama isteklerini işler.

import type { Runtime } from 'webextension-polyfill';

import {
  canConnectPort,
  isKnownPortName,
  isTrustedContentSender,
  isValidBatchScanMessage,
  isValidSingleScanMessage,
  checkContentScanRateLimit,
} from '@/messaging/sender-guards';
import {
  analyticsEntryFromPayload,
  recordScanStatsMany,
} from '@/services/analytics';
import type { ScanRunResult } from '@/services/scan/orchestrator';
import { normalizeIocInput } from '@/shared/core';

import {
  handleScanInputWithSource,
  runScanWithSideEffects,
  scanErrorResult,
  type ScanSource,
} from './messages';

// Port bağlantılarını doğrular; tekli ve toplu scan akışlarını yönetir.
export function registerPortHandlers(): void {
  chrome.runtime.onConnect.addListener((port) => {
    const sender = port.sender as Runtime.MessageSender | undefined;
    if (!port || !isKnownPortName(port.name) || !canConnectPort(port.name, sender)) {
      try {
        port.disconnect();
      } catch {
        // Port may already be gone.
      }
      return;
    }

    if (port.name === 'vt-single') {
      port.onMessage.addListener((msg) => {
        if (!isValidSingleScanMessage(msg)) {
          try {
            port.postMessage({
              type: 'SCAN_RESULT',
              result: {
                ok: false,
                error: 'invalid_message',
                errorKey: 'errorInvalidScanMessage',
              },
            });
          } catch {
            // Receiver disconnected.
          }
          return;
        }

        const fromContent = msg.source === 'content';
        if (fromContent && !isTrustedContentSender(sender)) {
          try {
            port.postMessage({
              type: 'SCAN_RESULT',
              result: {
                ok: false,
                error: 'unauthorized_sender',
                errorKey: 'errorInvalidScanMessage',
              },
            });
          } catch {
            // Receiver disconnected.
          }
          return;
        }

        if (fromContent) {
          const tabId = sender?.tab?.id ?? 0;
          const rateCheck = checkContentScanRateLimit(tabId);
          if (!rateCheck.ok) {
            try {
              port.postMessage({
                type: 'SCAN_RESULT',
                result: {
                  ok: false,
                  error: 'content_scan_rate_limit',
                  errorKey: rateCheck.errorKey || 'errorContentScanRateLimit',
                },
              });
            } catch {
              // Receiver disconnected.
            }
            return;
          }
        }

        const src: ScanSource = fromContent ? 'content' : 'popup';
        void handleScanInputWithSource(String(msg.payload ?? ''), src, {
          stripNoise: !!msg.stripNoise,
        })
          .then((result) => {
            try {
              port.postMessage({ type: 'SCAN_RESULT', result });
            } catch {
              // Receiver disconnected.
            }
          })
          .catch((err) => {
            try {
              port.postMessage({
                type: 'SCAN_RESULT',
                result: scanErrorResult(err),
              });
            } catch {
              // Receiver disconnected.
            }
          });
      });
      return;
    }

    port.onMessage.addListener((msg) => {
      if (!isValidBatchScanMessage(msg)) {
        try {
          port.postMessage({
            type: 'BATCH_ERROR',
            error: 'invalid_message',
            errorKey: 'errorInvalidScanMessage',
          });
        } catch {
          // Receiver disconnected.
        }
        return;
      }

      const lines = Array.isArray(msg.lines) ? msg.lines : [];
      const strip = !!msg.stripNoise;
      const includeAbuse = msg.includeAbuse !== false;
      const total = lines.length;
      let disconnected = false;

      port.onDisconnect.addListener(() => {
        disconnected = true;
      });

      void (async () => {
        const analyticsEntries: ReturnType<typeof analyticsEntryFromPayload>[] = [];
        const batchResultByLine = new Map<string, ScanRunResult>();
        for (let i = 0; i < lines.length; i++) {
          if (disconnected) {
            break;
          }
          const line = lines[i];
          const prepared = strip ? normalizeIocInput(line) : String(line ?? '').trim();
          if (!prepared) {
            port.postMessage({
              type: 'BATCH_LINE',
              index: i,
              total,
              status: 'empty',
              raw: String(line ?? ''),
            });
            continue;
          }
          try {
            const cachedResult = batchResultByLine.get(prepared);
            if (cachedResult) {
              port.postMessage({
                type: 'BATCH_LINE',
                index: i,
                total,
                line: prepared,
                ...cachedResult,
              });
              continue;
            }
            const result = await runScanWithSideEffects(prepared, 'batch', {
              skipExtras: true,
              skipRecent: true,
              skipAnalytics: true,
              includeAbuse,
            });
            batchResultByLine.set(prepared, result);
            if (result.ok) {
              analyticsEntries.push(analyticsEntryFromPayload(result));
            }
            port.postMessage({
              type: 'BATCH_LINE',
              index: i,
              total,
              line: prepared,
              ...result,
            });
          } catch (err) {
            port.postMessage({
              type: 'BATCH_LINE',
              index: i,
              total,
              line: prepared,
              ok: false,
              error: err instanceof Error ? err.message : 'Scan failed',
            });
          }
        }
        if (disconnected) {
          return;
        }
        await recordScanStatsMany(analyticsEntries);
        port.postMessage({ type: 'BATCH_DONE' });
      })().catch((err) => {
        try {
          port.postMessage({
            type: 'BATCH_ERROR',
            error: err instanceof Error ? err.message : 'Batch failed',
          });
        } catch {
          // Receiver disconnected.
        }
      });
    });
  });
}
