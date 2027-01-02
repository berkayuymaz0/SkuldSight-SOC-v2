import { describe, expect, it } from 'vitest';

import {
  decidePortInterrupt,
  PORT_SOFT_TERMINAL_KEYS,
  softTerminalErrorKeyFor,
} from './port-terminal';

describe('port-terminal', () => {
  it('maps soft-terminal reasons to stable errorKeys', () => {
    expect(softTerminalErrorKeyFor('phase_b_timeout')).toBe(PORT_SOFT_TERMINAL_KEYS.phaseBTimeout);
    expect(softTerminalErrorKeyFor('invalid_message')).toBe(PORT_SOFT_TERMINAL_KEYS.invalidWire);
    expect(softTerminalErrorKeyFor('disconnect')).toBe(PORT_SOFT_TERMINAL_KEYS.disconnect);
    expect(softTerminalErrorKeyFor('error_finish')).toBe(PORT_SOFT_TERMINAL_KEYS.scanFailed);
    expect(softTerminalErrorKeyFor('error_finish', { errorKey: 'errorVtUnauthorized' })).toBe(
      'errorVtUnauthorized',
    );
  });

  it('soft-finalizes when partial progress exists', () => {
    expect(
      decidePortInterrupt({ reason: 'disconnect', hasPartialProgress: true }),
    ).toEqual({ kind: 'soft_finalize', errorKey: 'errorPortDisconnected' });
    expect(
      decidePortInterrupt({ reason: 'invalid_message', hasPartialProgress: true }),
    ).toEqual({ kind: 'soft_finalize', errorKey: 'errorNoResponse' });
  });

  it('hard-errors before partial progress', () => {
    expect(
      decidePortInterrupt({ reason: 'disconnect', hasPartialProgress: false }),
    ).toEqual({ kind: 'hard_error', errorKey: 'errorExtension' });
    expect(
      decidePortInterrupt({ reason: 'invalid_message', hasPartialProgress: false }),
    ).toEqual({ kind: 'hard_error', errorKey: 'errorNoResponse' });
    expect(
      decidePortInterrupt({ reason: 'missing_result', hasPartialProgress: false }),
    ).toEqual({ kind: 'hard_error', errorKey: 'errorNoResponse' });
  });

  it('always soft-finalizes phase_b_timeout', () => {
    expect(
      decidePortInterrupt({ reason: 'phase_b_timeout', hasPartialProgress: false }),
    ).toEqual({ kind: 'soft_finalize', errorKey: 'errorPeerTimeout' });
  });
});
