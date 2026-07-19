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
import {
  completeAsyncScanPeers,
  needsAsyncPeerPhase,
} from '@/services/scan/orchestrator';
import { normalizeIocInput } from '@/shared/core';

import {
  handleScanInputWithSource,
  persistFinalScanResult,
  runScanWithSideEffects,
  scanErrorResult,
  type ScanSource,
} from '@/services/scan/with-side-effects';

// Port bağlantılarını doğrular; tekli ve toplu scan akışlarını yönetir.
export function registerPortHandlers(): void {
  chrome.runtime.onConnect.addListener((port: chrome.runtime.Port) => {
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
      port.onMessage.addListener((raw: unknown) => {
        if (!isValidSingleScanMessage(raw)) {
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
        const msg = raw;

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

        const forceRefresh = !!msg.forceRefresh;
        const scanOpts = {
          stripNoise: !!msg.stripNoise,
          signal: abortController.signal,
          // Popup'tan gelen her Search taze sonuç ister; content inline cache kullanmaya devam eder.
          bypassCache: !fromContent || forceRefresh,
          // Progressive UX: sync önce, Phase B + persist sonra.
          deferAsyncPeers: true,
          skipPersist: true,
        };
        void handleScanInputWithSource(String(msg.payload ?? ''), src, scanOpts)
          .then(async (result) => {
            if (disconnected || abortController.signal.aborted) {
              return;
            }
            const runPhaseB = await needsAsyncPeerPhase(result, scanOpts);
            try {
              port.postMessage({
                type: 'SCAN_RESULT',
                result: runPhaseB ? { ...result, asyncPeersPending: true } : result,
                phase: runPhaseB ? 'sync' : 'final',
              });
            } catch {
              // Receiver disconnected.
            }
            if (!runPhaseB) {
              try {
                await persistFinalScanResult(result, src, scanOpts);
              } catch {
                // Persist hatası UI'ı bloklamamalı — sonuç zaten iletildi.
              }
              return;
            }
            try {
              const finalResult = await completeAsyncScanPeers(result, scanOpts);
              if (disconnected || abortController.signal.aborted) {
                return;
              }
              // Önce UI'a final; persist ayrı — throw UI'ı stuck bırakmasın.
              try {
                port.postMessage({
                  type: 'SCAN_RESULT',
                  result: { ...finalResult, asyncPeersPending: false },
                  phase: 'final',
                });
              } catch {
                // Receiver disconnected.
              }
              try {
                await persistFinalScanResult(finalResult, src, scanOpts);
              } catch {
                // Persist hatası UI'ı bloklamamalı.
              }
            } catch {
              if (disconnected || abortController.signal.aborted) {
                return;
              }
              // Phase B hatası sync sonucu bozmaz; final olarak sync'i tekrar işaretle
              try {
                port.postMessage({
                  type: 'SCAN_RESULT',
                  result,
                  phase: 'final',
                });
              } catch {
                // Receiver disconnected.
              }
              try {
                await persistFinalScanResult(result, src, scanOpts);
              } catch {
                // Persist hatası UI'ı bloklamamalı.
              }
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
                phase: 'final',
              });
            } catch {
              // Receiver disconnected.
            }
          });
      });
      return;
    }

    port.onMessage.addListener((raw: unknown) => {
      if (!isValidBatchScanMessage(raw)) {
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
      const msg = raw;

      const lines = Array.isArray(msg.lines) ? msg.lines : [];
      const strip = !!msg.stripNoise;
      const skipIntegrationIds = Array.isArray(msg.skipIntegrationIds)
        ? msg.skipIntegrationIds.map(String).filter(Boolean)
        : undefined;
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
              skipAsyncPeers: true,
              skipIntegrationIds,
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
            const e = err as { message?: string; errorKey?: string };
            try {
              port.postMessage({
                type: 'BATCH_LINE',
                index: i,
                total,
                line: prepared,
                ok: false,
                error: e?.message ? String(e.message) : 'Scan failed',
                errorKey: e?.errorKey ? String(e.errorKey) : 'errorScanFailed',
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
