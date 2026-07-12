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

        const fromContent = isTrustedContentSender(sender);
        // Attribution / rate-limit gönderen bağlamından türetilir; istemci `source` alanına güvenilmez.
        if (msg.source === 'content' && !fromContent) {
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
        let disconnected = false;
        const abortController = new AbortController();
        port.onDisconnect.addListener(() => {
          disconnected = true;
          abortController.abort();
        });

        const forceRefresh = !!(msg as { forceRefresh?: boolean }).forceRefresh;
        void handleScanInputWithSource(String(msg.payload ?? ''), src, {
          stripNoise: !!msg.stripNoise,
          signal: abortController.signal,
          // Popup'tan gelen her Search taze sonuç ister; content inline cache kullanmaya devam eder.
          bypassCache: !fromContent || forceRefresh,
        })
          .then((result) => {
            if (disconnected || abortController.signal.aborted) {
              return;
            }
            try {
              port.postMessage({ type: 'SCAN_RESULT', result });
            } catch {
              // Receiver disconnected.
            }
          })
          .catch((err) => {
            if (disconnected || abortController.signal.aborted) {
              return;
            }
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
      const abortController = new AbortController();

      port.onDisconnect.addListener(() => {
        disconnected = true;
        abortController.abort();
      });

      void (async () => {
        const analyticsEntries: ReturnType<typeof analyticsEntryFromPayload>[] = [];
        const batchResultByLine = new Map<string, ScanRunResult>();
        for (let i = 0; i < lines.length; i++) {
          if (disconnected || abortController.signal.aborted) {
            break;
          }
          const line = lines[i];
          const prepared = strip ? normalizeIocInput(line) : String(line ?? '').trim();
          if (!prepared) {
            if (disconnected || abortController.signal.aborted) {
              break;
            }
            try {
              port.postMessage({
                type: 'BATCH_LINE',
                index: i,
                total,
                status: 'empty',
                raw: String(line ?? ''),
              });
            } catch {
              // Receiver disconnected.
            }
            continue;
          }
          try {
            const cachedResult = batchResultByLine.get(prepared);
            if (cachedResult) {
              if (disconnected || abortController.signal.aborted) {
                break;
              }
              try {
                port.postMessage({
                  type: 'BATCH_LINE',
                  index: i,
                  total,
                  line: prepared,
                  ...cachedResult,
                });
              } catch {
                // Receiver disconnected.
              }
              continue;
            }
            const result = await runScanWithSideEffects(prepared, 'batch', {
              skipExtras: true,
              skipRecent: true,
              skipAnalytics: true,
              includeAbuse,
              signal: abortController.signal,
              bypassCache: true,
            });
            if (disconnected || abortController.signal.aborted) {
              break;
            }
            batchResultByLine.set(prepared, result);
            if (result.ok) {
              analyticsEntries.push(analyticsEntryFromPayload(result));
            }
            try {
              port.postMessage({
                type: 'BATCH_LINE',
                index: i,
                total,
                line: prepared,
                ...result,
              });
            } catch {
              // Receiver disconnected.
            }
          } catch (err) {
            if (disconnected || abortController.signal.aborted) {
              break;
            }
            try {
              port.postMessage({
                type: 'BATCH_LINE',
                index: i,
                total,
                line: prepared,
                ok: false,
                error: err instanceof Error ? err.message : 'Scan failed',
              });
            } catch {
              // Receiver disconnected.
            }
          }
        }
        if (disconnected || abortController.signal.aborted) {
          return;
        }
        await recordScanStatsMany(analyticsEntries);
        try {
          port.postMessage({ type: 'BATCH_DONE' });
        } catch {
          // Receiver disconnected.
        }
      })().catch((err) => {
        if (disconnected || abortController.signal.aborted) {
          return;
        }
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
