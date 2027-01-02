// Thin chrome.runtime.connect wrapper — popup + content ortak vt-single oturumu.

import { safeParseScanResultMessage } from '@/core/schemas/scan-port-wire';
import { logBackgroundError } from '@/shared/log-background-error';
import { PHASE_B_TIMEOUT_MS } from '@/shared/scan/timeouts';
import {
  decideSingleScanPortMessage,
  type ScanPortResultLike,
  type SingleScanPortDecision,
  type SingleScanPortIncoming,
} from '@/shared/scan/port-session-reducer';

export type SingleScanPortPostPayload = {
  payload: string;
  stripNoise?: boolean;
  source?: 'popup' | 'content';
  forceRefresh?: boolean;
};

export type CreateSingleScanPortSessionOptions = {
  /** Stale session / generation kontrolü. */
  isStale?: () => boolean;
  /** Phase B watchdog süresi (ms). */
  phaseBTimeoutMs?: number;
  /** Karar sonrası UI yan etkileri. */
  onDecision: (decision: SingleScanPortDecision) => void;
  /** Phase B watchdog tetiklenince (final gelmedi). */
  onPhaseBTimeout?: () => void;
  /** Port beklenmedik kopunca (karar dışı). */
  onDisconnect?: () => void;
  /** Invalid wire payload (Zod fail) — treat like interrupt so UI does not stick loading. */
  onInvalidMessage?: (raw: unknown) => void;
};

export type SingleScanPortSession = {
  port: chrome.runtime.Port;
  postScan: (msg: SingleScanPortPostPayload) => void;
  disconnect: () => void;
  finish: () => void;
  armPhaseBWatchdog: () => void;
  clearPhaseBWatchdog: () => void;
  /** true after finish()/disconnect cleanup. */
  isFinished: () => boolean;
};

/**
 * vt-single bağlar; SCAN_RESULT mesajlarını reducer ile normalize eder.
 * Timer (overall timeout) çağıranın sorumluluğunda kalır — popup/content süreleri farklı.
 */
export function createSingleScanPortSession(
  opts: CreateSingleScanPortSessionOptions,
): SingleScanPortSession {
  const phaseBTimeoutMs = opts.phaseBTimeoutMs ?? PHASE_B_TIMEOUT_MS;
  const port = chrome.runtime.connect({ name: 'vt-single' });
  let finished = false;
  let phaseBArmed = false;
  let phaseBWatchdog: ReturnType<typeof setTimeout> | null = null;

  function clearPhaseBWatchdog(): void {
    if (phaseBWatchdog != null) {
      clearTimeout(phaseBWatchdog);
      phaseBWatchdog = null;
    }
    phaseBArmed = false;
  }

  function finish(): void {
    finished = true;
    clearPhaseBWatchdog();
    try {
      port.disconnect();
    } catch {
      // Port may already be gone.
    }
  }

  function armPhaseBWatchdog(): void {
    clearPhaseBWatchdog();
    phaseBArmed = true;
    phaseBWatchdog = setTimeout(() => {
      phaseBWatchdog = null;
      phaseBArmed = false;
      if (finished || opts.isStale?.()) {
        return;
      }
      opts.onPhaseBTimeout?.();
      finish();
    }, phaseBTimeoutMs);
  }

  port.onMessage.addListener((raw: unknown) => {
    if (finished || opts.isStale?.()) {
      return;
    }
    const parsed = safeParseScanResultMessage(raw);
    if (!parsed.success) {
      console.error('[SkuldSight:ports:vt-single:wire]', 'invalid_scan_result_message');
      clearPhaseBWatchdog();
      opts.onInvalidMessage?.(raw);
      finish();
      return;
    }
    const msg = parsed.data as SingleScanPortIncoming;
    const decision = decideSingleScanPortMessage(msg, {
      stale: opts.isStale?.(),
      alreadyFinished: finished,
    });
    if (decision.kind === 'ignore') {
      return;
    }
    if (decision.kind === 'apply_wait' && decision.armPhaseB) {
      armPhaseBWatchdog();
    } else {
      clearPhaseBWatchdog();
    }
    opts.onDecision(decision);
  });

  port.onDisconnect.addListener(() => {
    const detail = chrome.runtime.lastError?.message;
    if (detail) {
      console.error('[SkuldSight:ports:vt-single:disconnect]', detail);
    }
    const wasPhaseB = phaseBArmed;
    clearPhaseBWatchdog();
    if (finished) {
      return;
    }
    // Stale: still notify once so clients can clear overall timers (content finishPort).
    if (opts.isStale?.()) {
      opts.onDisconnect?.();
      finished = true;
      return;
    }
    // Mid Phase B: treat disconnect like Phase B timeout so clients can finalize pending UI
    if (wasPhaseB) {
      opts.onPhaseBTimeout?.();
      finished = true;
      return;
    }
    opts.onDisconnect?.();
    finished = true;
  });

  return {
    port,
    postScan(msg) {
      try {
        port.postMessage({
          type: 'SCAN_SINGLE',
          payload: msg.payload,
          stripNoise: msg.stripNoise,
          source: msg.source,
          forceRefresh: msg.forceRefresh,
        });
      } catch (err) {
        logBackgroundError('ports:vt-single:postScan', err);
        if (finished || opts.isStale?.()) {
          return;
        }
        opts.onDisconnect?.();
        finish();
      }
    },
    disconnect: finish,
    finish,
    armPhaseBWatchdog,
    clearPhaseBWatchdog,
    isFinished: () => finished,
  };
}

export type { ScanPortResultLike, SingleScanPortDecision };
