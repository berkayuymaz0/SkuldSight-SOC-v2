// Shared progressive-scan soft-terminal policy (popup ↔ content).
// Surfaces own DOM/render; this module owns the errorKey matrix + interrupt decision.

export const PORT_SOFT_TERMINAL_KEYS = {
  phaseBTimeout: 'errorPeerTimeout',
  invalidWire: 'errorNoResponse',
  disconnect: 'errorPortDisconnected',
  scanFailed: 'errorScanFailed',
} as const;

export type PortSoftTerminalReason =
  | 'phase_b_timeout'
  | 'invalid_message'
  | 'disconnect'
  | 'error_finish';

export type PortInterruptReason = PortSoftTerminalReason | 'missing_result';

export type PortInterruptDecision =
  | { kind: 'soft_finalize'; errorKey: string }
  | { kind: 'hard_error'; errorKey: string };

/** Canonical soft-terminal errorKey for a progressive-scan interrupt reason. */
export function softTerminalErrorKeyFor(
  reason: PortSoftTerminalReason,
  result?: { errorKey?: unknown } | null,
): string {
  switch (reason) {
    case 'phase_b_timeout':
      return PORT_SOFT_TERMINAL_KEYS.phaseBTimeout;
    case 'invalid_message':
      return PORT_SOFT_TERMINAL_KEYS.invalidWire;
    case 'disconnect':
      return PORT_SOFT_TERMINAL_KEYS.disconnect;
    case 'error_finish':
      return typeof result?.errorKey === 'string'
        ? result.errorKey
        : PORT_SOFT_TERMINAL_KEYS.scanFailed;
  }
}

/**
 * Decide soft-finalize vs hard error for port interrupts.
 * `hasPartialProgress` = UI already applied a partial/ok result (popup: awaitingFinal||sawOk;
 * content: awaitingFinal && lastResult).
 */
export function decidePortInterrupt(opts: {
  reason: PortInterruptReason;
  hasPartialProgress: boolean;
  result?: { errorKey?: unknown } | null;
}): PortInterruptDecision {
  if (opts.reason === 'phase_b_timeout') {
    return {
      kind: 'soft_finalize',
      errorKey: softTerminalErrorKeyFor('phase_b_timeout'),
    };
  }
  if (opts.reason === 'missing_result') {
    return { kind: 'hard_error', errorKey: PORT_SOFT_TERMINAL_KEYS.invalidWire };
  }
  if (opts.hasPartialProgress) {
    return {
      kind: 'soft_finalize',
      errorKey: softTerminalErrorKeyFor(opts.reason, opts.result),
    };
  }
  if (opts.reason === 'disconnect') {
    // Pre-partial disconnect — surface shows extension/connectivity copy.
    return { kind: 'hard_error', errorKey: 'errorExtension' };
  }
  if (opts.reason === 'error_finish') {
    return {
      kind: 'hard_error',
      errorKey: softTerminalErrorKeyFor('error_finish', opts.result),
    };
  }
  return { kind: 'hard_error', errorKey: PORT_SOFT_TERMINAL_KEYS.invalidWire };
}
