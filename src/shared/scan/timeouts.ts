// Shared scan / peer deadline constants (Chrome-free).

/** Phase-B / progressive peer soft watchdog (popup + content). */
export const PHASE_B_TIMEOUT_MS = 45_000;

/** Per-peer lookup deadline inside fan-out (hang bulkhead). */
export const PEER_LOOKUP_TIMEOUT_MS = 45_000;

/**
 * VT URL analysis poll budget (~8 × 20s) needs a longer hang bulkhead than
 * Abuse/USOM. Used when `skipPolling` is not set.
 */
export const VT_PEER_LOOKUP_TIMEOUT_MS = 180_000;

/** Content inline scan overall wall (port disconnect). */
export const INLINE_SCAN_TIMEOUT_MS = 45_000;

/** Popup single-scan overall wall. */
export const SINGLE_SCAN_TIMEOUT_MS = 180_000;

/** RUN_INTEGRATION_LOOKUP message path. */
export const INTEGRATION_LOOKUP_TIMEOUT_MS = 45_000;
