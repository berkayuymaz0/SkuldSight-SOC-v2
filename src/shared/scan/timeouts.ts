// Shared scan / peer deadline constants (Chrome-free).

/** Per-peer lookup deadline inside fan-out (hang bulkhead). */
export const PEER_LOOKUP_TIMEOUT_MS = 45_000;

/**
 * VT URL analysis poll budget (~8 × 20s) needs a longer hang bulkhead than
 * Abuse/USOM. Used when `skipPolling` is not set.
 */
export const VT_PEER_LOOKUP_TIMEOUT_MS = 180_000;

/**
 * Client Phase-B / progressive peer soft watchdog (popup + content).
 * Must be ≥ longest peer hang budget (VT poll) so disconnect does not abort
 * remaining peers early — derived as max(PEER, VT) for hierarchy clarity.
 */
export const PHASE_B_TIMEOUT_MS = Math.max(
  PEER_LOOKUP_TIMEOUT_MS,
  VT_PEER_LOOKUP_TIMEOUT_MS,
);

/**
 * Content inline scan overall wall (port disconnect).
 * Aligned with Phase-B / longest peer hang so VT poll is not cut by content disconnect.
 */
export const INLINE_SCAN_TIMEOUT_MS = PHASE_B_TIMEOUT_MS;

/** Popup single-scan overall wall. */
export const SINGLE_SCAN_TIMEOUT_MS = PHASE_B_TIMEOUT_MS;

/** RUN_INTEGRATION_LOOKUP message path (non-VT peer bulkhead). */
export const INTEGRATION_LOOKUP_TIMEOUT_MS = PEER_LOOKUP_TIMEOUT_MS;

/** Popup vt-batch client wall — soft disconnect + interrupted finalize. */
export function batchWallTimeoutMs(lineCount: number): number {
  return Math.min(
    Math.max(lineCount, 1) * PEER_LOOKUP_TIMEOUT_MS,
    PHASE_B_TIMEOUT_MS * 4,
  );
}
