/**
 * Thin cancel façade for vt-single / vt-batch client sessions.
 *
 * ## Ownership matrix
 * | Concern | Owner |
 * |---------|--------|
 * | Generation / `scanSessionId` / `inlineScanGeneration` | UI (popup / content) |
 * | Port disconnect | UI — **must** follow session bump |
 * | `AbortController` + in-flight HTTP abort | Background (`onDisconnect`) |
 * | Soft finalize pending peers (`skipped` / `error`) | UI only |
 * | Post-abort `SCAN_RESULT` / `BATCH_*` | Never (BG suppresses) |
 *
 * **Invariant:** bump session ⇒ disconnect active port. Never bump and leave SW work alive.
 */

export type DisconnectablePort = {
  disconnect: () => void;
};

/**
 * Bump generation first, then take+disconnect the live port.
 * `takePort` should clear the UI port ref and return the previous handle (or null).
 */
export function bumpSessionAndDisconnect(opts: {
  bumpSession: () => void;
  takePort: () => DisconnectablePort | null | undefined;
}): void {
  opts.bumpSession();
  const port = opts.takePort();
  if (!port) {
    return;
  }
  try {
    port.disconnect();
  } catch {
    // Port may already be gone.
  }
}
