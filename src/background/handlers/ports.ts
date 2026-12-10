// Uzun süreli port bağlantıları (vt-single, vt-batch).
// Popup ve content script'ten gelen tekli ve toplu tarama isteklerini işler.

import type { Runtime } from 'webextension-polyfill';

import {
  canConnectPort,
  checkContentScanRateLimit,
  isKnownPortName,
  isTrustedContentSender,
  parseBatchScanMessage,
  parseSingleScanMessage,
} from '@/messaging/sender-guards';
import {
  encodeBatchDone,
  encodeBatchError,
  encodeBatchLine,
  encodeScanResult,
} from '@/messaging/port-encode';
import { resolveBatchSkipIntegrationIds } from '@/messaging/port-protocol';
import {
  analyticsEntryFromPayload,
  recordScanStatsMany,
} from '@/services/analytics';
import {
  appendScanEvents,
  buildScanEventFromPayload,
} from '@/services/scan-events';
import {
  BatchFast,
  handleScanInputStreaming,
  policyToOptions,
  resolveLiveScanPolicy,
  scanErrorResult,
  toWireScanPayload,
  type ScanSource,
  type WireScanRunResult,
} from '@/services/scan';
import { normalizeIocInput } from '@/shared/core';
import { detectIoc } from '@/core/ioc/detect';
import { logBackgroundError } from '@/shared/log-background-error';
import type { ScanEvent } from '@/shared/scan-events';



function safePortPost(port: chrome.runtime.Port, msg: unknown): boolean {
  try {
    port.postMessage(msg);
    return true;
  } catch {
    // Receiver disconnected.
    return false;
  }
}

/** Post; on failure mark port dead and abort in-flight work (no further DONE/RESULT). */
function postOrAbort(
  port: chrome.runtime.Port,
  msg: unknown,
  onDead: () => void,
): boolean {
  if (!safePortPost(port, msg)) {
    onDead();
    return false;
  }
  return true;
}

/** Encode then post; encode failure tries a minimal error terminal, else disconnect. */
function postEncodedOrAbort(
  port: chrome.runtime.Port,
  encoded: unknown | null,
  onDead: () => void,
  kind: 'single' | 'batch' = 'single',
): boolean {
  if (encoded) {
    return postOrAbort(port, encoded, onDead);
  }
  logBackgroundError('ports:encodeFail', new Error(`encode_${kind}_null`));
  const fallback =
    kind === 'batch'
      ? encodeBatchError({ errorKey: 'errorNoResponse' })
      : encodeScanResult({
          phase: 'final',
          result: { ok: false, errorKey: 'errorNoResponse' },
        });
  if (fallback && postOrAbort(port, fallback, onDead)) {
    onDead();
    try {
      port.disconnect();
    } catch {
      /* already gone */
    }
    return false;
  }
  onDead();
  try {
    port.disconnect();
  } catch {
    /* already gone */
  }
  return false;
}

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
      let disconnected = false;
      let abortController = new AbortController();
      const markDead = (): void => {
        disconnected = true;
        abortController.abort();
      };
      port.onDisconnect.addListener(() => {
        markDead();
      });

      port.onMessage.addListener((raw: unknown) => {
        const msg = parseSingleScanMessage(raw);
        if (!msg) {
          postEncodedOrAbort(
            port,
            encodeScanResult({
              result: {
                ok: false,
                error: 'invalid_message',
                errorKey: 'errorInvalidScanMessage',
              },
              phase: 'final',
            }),
            markDead,
          );
          return;
        }

        const fromContent = isTrustedContentSender(sender);
        // Attribution / rate-limit gönderen bağlamından türetilir; istemci `source` alanına güvenilmez.
        if (msg.source === 'content' && !fromContent) {
          postEncodedOrAbort(
            port,
            encodeScanResult({
              result: {
                ok: false,
                error: 'unauthorized_sender',
                errorKey: 'errorInvalidScanMessage',
              },
              phase: 'final',
            }),
            markDead,
          );
          return;
        }

        if (fromContent) {
          const tabId = sender?.tab?.id ?? 0;
          const rateCheck = checkContentScanRateLimit(tabId);
          if (!rateCheck.ok) {
            postEncodedOrAbort(
              port,
              encodeScanResult({
                result: {
                  ok: false,
                  error: 'content_scan_rate_limit',
                  errorKey: rateCheck.errorKey || 'errorContentScanRateLimit',
                },
                phase: 'final',
              }),
              markDead,
            );
            return;
          }
        }

        // One in-flight scan per port — abort previous; capture THIS run's signal
        // so progress/catch closures do not observe a newer AbortController.
        const runAbort = new AbortController();
        abortController.abort();
        abortController = runAbort;
        const runSignal = runAbort.signal;
        if (disconnected) {
          return;
        }

        const src: ScanSource = fromContent ? 'content' : 'popup';
        const forceRefresh = !!msg.forceRefresh;
        const policy = resolveLiveScanPolicy(fromContent, forceRefresh);
        const scanOpts = {
          ...policyToOptions(policy),
          stripNoise: !!msg.stripNoise,
          signal: runSignal,
        };

        void handleScanInputStreaming(
          String(msg.payload ?? ''),
          src,
          scanOpts,
          async ({ result, phase, pendingPeers }) => {
            if (disconnected || runSignal.aborted) {
              return;
            }
            const pending = pendingPeers ?? result.pendingPeers ?? [];
            postEncodedOrAbort(
              port,
              encodeScanResult({
                result: {
                  ...toWireScanPayload(result),
                  pendingPeers: pending,
                  asyncPeersPending: pending.length > 0,
                },
                phase,
                pendingPeers: pending,
              }),
              markDead,
            );
          },
        ).catch((err) => {
          if (disconnected || runSignal.aborted) {
            return;
          }
          logBackgroundError('ports:vt-single', err);
          postEncodedOrAbort(
            port,
            encodeScanResult({
              result: scanErrorResult(err),
              phase: 'final',
              pendingPeers: [],
            }),
            markDead,
          );
        });
      });
      return;
    }

    if (port.name === 'vt-batch') {
      let disconnected = false;
      let abortController = new AbortController();
      const markDead = (): void => {
        disconnected = true;
        abortController.abort();
      };
      port.onDisconnect.addListener(() => {
        markDead();
      });

      port.onMessage.addListener((raw: unknown) => {
        const msg = parseBatchScanMessage(raw);
        if (!msg) {
          postEncodedOrAbort(
            port,
            encodeBatchError({
              error: 'invalid_message',
              errorKey: 'errorInvalidScanMessage',
            }),
            markDead,
          );
          return;
        }

        const runAbort = new AbortController();
        abortController.abort();
        abortController = runAbort;
        const runSignal = runAbort.signal;
        if (disconnected) {
          return;
        }

        const lines = msg.lines;
        const strip = !!msg.stripNoise;
        const skipIntegrationIds = resolveBatchSkipIntegrationIds(msg);
        const total = lines.length;

        void (async () => {
          const analyticsEntries: ReturnType<typeof analyticsEntryFromPayload>[] = [];
          const scanEvents: ScanEvent[] = [];
          const batchResultByLine = new Map<string, WireScanRunResult>();
          for (let i = 0; i < lines.length; i++) {
            if (disconnected || runSignal.aborted) {
              break;
            }
            const line = lines[i];
            const prepared = strip ? normalizeIocInput(line) : String(line ?? '').trim();
            if (!prepared) {
              if (disconnected || runSignal.aborted) {
                break;
              }
              if (
                !postEncodedOrAbort(
                  port,
                  encodeBatchLine({
                    index: i,
                    total,
                    status: 'empty',
                    raw: String(line ?? ''),
                  }),
                  markDead,
                  'batch',
                )
              ) {
                break;
              }
              continue;
            }
            try {
              const cachedResult = batchResultByLine.get(prepared);
              if (cachedResult) {
                if (disconnected || runSignal.aborted) {
                  break;
                }
                if (
                  !postEncodedOrAbort(
                    port,
                    encodeBatchLine({
                      index: i,
                      total,
                      line: prepared,
                      result: cachedResult,
                    }),
                    markDead,
                    'batch',
                  )
                ) {
                  break;
                }
                continue;
              }
              const lineStartedAt = Date.now();
              const result = await handleScanInputStreaming(
                prepared,
                'batch',
                {
                  ...policyToOptions(BatchFast),
                  skipIntegrationIds,
                  signal: runSignal,
                },
                // Batch cares about final only — ignore per-peer partials.
                undefined,
              );
              if (disconnected || runSignal.aborted) {
                break;
              }
              const wireResult = toWireScanPayload(result);
              batchResultByLine.set(prepared, wireResult);
              if (wireResult.ok) {
                analyticsEntries.push(analyticsEntryFromPayload(wireResult));
              }
              const evt = buildScanEventFromPayload(wireResult, {
                source: 'batch',
                startedAt: lineStartedAt,
              });
              if (evt) scanEvents.push(evt);
              if (
                !postEncodedOrAbort(
                  port,
                  encodeBatchLine({
                    index: i,
                    total,
                    line: prepared,
                    result: wireResult,
                  }),
                  markDead,
                  'batch',
                )
              ) {
                break;
              }
            } catch (err) {
              if (disconnected || runSignal.aborted) {
                break;
              }
              logBackgroundError('ports:vt-batch:line', err);
              const mapped = scanErrorResult(err);
              const detected = detectIoc(prepared);
              const lineEvt =
                detected.kind !== 'unknown'
                  ? buildScanEventFromPayload(
                      { ...mapped, ioc: prepared, iocKind: detected.kind },
                      { source: 'batch', startedAt: Date.now() },
                    )
                  : null;
              if (lineEvt) scanEvents.push(lineEvt);
              if (
                !postEncodedOrAbort(
                  port,
                  encodeBatchLine({
                    index: i,
                    total,
                    line: prepared,
                    result: mapped,
                  }),
                  markDead,
                  'batch',
                )
              ) {
                break;
              }
            }
          }

          async function flushBatchSideEffects(): Promise<void> {
            try {
              await recordScanStatsMany(analyticsEntries);
            } catch (err) {
              logBackgroundError('ports:vt-batch:persist', err);
            }
            try {
              await appendScanEvents(scanEvents);
            } catch (err) {
              logBackgroundError('ports:vt-batch:appendEvents', err);
            }
          }

          if (disconnected || runSignal.aborted) {
            // Flush completed lines so dashboard/analytics keep partial batch progress.
            await flushBatchSideEffects();
            return;
          }
          await flushBatchSideEffects();
          postEncodedOrAbort(port, encodeBatchDone(), markDead, 'batch');
        })().catch((err) => {
          if (disconnected || runSignal.aborted) {
            return;
          }
          logBackgroundError('ports:vt-batch', err);
          const mapped = scanErrorResult(err);
          postEncodedOrAbort(
            port,
            encodeBatchError({
              error: mapped.error || 'Batch failed',
              errorKey: mapped.errorKey || 'errorBatchFailed',
            }),
            markDead,
            'batch',
          );
        });
      });
      return;
    }
  });
}
