import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSingleScanPortSession } from './port-session';

type FakePort = {
  name: string;
  postMessage: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  onMessage: { addListener: (fn: (msg: unknown) => void) => void; _emit: (msg: unknown) => void };
  onDisconnect: { addListener: (fn: () => void) => void; _emit: () => void };
};

function makeFakePort(): FakePort {
  let onMessage: ((msg: unknown) => void) | null = null;
  let onDisconnect: (() => void) | null = null;
  return {
    name: 'vt-single',
    postMessage: vi.fn(),
    disconnect: vi.fn(),
    onMessage: {
      addListener(fn) {
        onMessage = fn;
      },
      _emit(msg) {
        onMessage?.(msg);
      },
    },
    onDisconnect: {
      addListener(fn) {
        onDisconnect = fn;
      },
      _emit() {
        onDisconnect?.();
      },
    },
  };
}

describe('createSingleScanPortSession', () => {
  let port: FakePort;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function installPort(): FakePort {
    port = makeFakePort();
    vi.stubGlobal('chrome', {
      runtime: {
        connect: vi.fn(() => port),
        lastError: undefined,
      },
    });
    return port;
  }

  it('applies a final SCAN_RESULT decision and does not arm Phase B', () => {
    installPort();
    const onDecision = vi.fn();
    createSingleScanPortSession({ onDecision });
    port.onMessage._emit({
      type: 'SCAN_RESULT',
      phase: 'final',
      result: { ok: true },
    });
    expect(onDecision).toHaveBeenCalledTimes(1);
    expect(onDecision.mock.calls[0]![0]).toMatchObject({ kind: 'apply_finish', phase: 'final' });
  });

  it('arms the Phase B watchdog on a pending partial result and fires onPhaseBTimeout', () => {
    vi.useFakeTimers();
    installPort();
    const onDecision = vi.fn();
    const onPhaseBTimeout = vi.fn();
    const session = createSingleScanPortSession({
      onDecision,
      onPhaseBTimeout,
      phaseBTimeoutMs: 5_000,
    });
    port.onMessage._emit({
      type: 'SCAN_RESULT',
      phase: 'partial',
      result: { ok: true, asyncPeersPending: true },
    });
    expect(onDecision).toHaveBeenCalledTimes(1);
    expect(onDecision.mock.calls[0]![0]).toMatchObject({ kind: 'apply_wait', armPhaseB: true });
    expect(onPhaseBTimeout).not.toHaveBeenCalled();
    expect(session.isFinished()).toBe(false);

    vi.advanceTimersByTime(5_000);

    expect(onPhaseBTimeout).toHaveBeenCalledTimes(1);
    expect(session.isFinished()).toBe(true);
    expect(port.disconnect).toHaveBeenCalled();
  });

  it('clears the Phase B watchdog once a final result arrives before timeout', () => {
    vi.useFakeTimers();
    installPort();
    const onDecision = vi.fn();
    const onPhaseBTimeout = vi.fn();
    createSingleScanPortSession({ onDecision, onPhaseBTimeout, phaseBTimeoutMs: 5_000 });

    port.onMessage._emit({
      type: 'SCAN_RESULT',
      phase: 'partial',
      result: { ok: true, asyncPeersPending: true },
    });
    port.onMessage._emit({
      type: 'SCAN_RESULT',
      phase: 'final',
      result: { ok: true },
    });

    vi.advanceTimersByTime(10_000);

    expect(onPhaseBTimeout).not.toHaveBeenCalled();
    expect(onDecision).toHaveBeenCalledTimes(2);
    expect(onDecision.mock.calls[1]![0]).toMatchObject({ kind: 'apply_finish', phase: 'final' });
  });

  it('drops an invalid wire message, calls onInvalidMessage, and finishes the session', () => {
    installPort();
    const onDecision = vi.fn();
    const onInvalidMessage = vi.fn();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const session = createSingleScanPortSession({ onDecision, onInvalidMessage });

    port.onMessage._emit({ type: 'NOPE' });

    expect(onDecision).not.toHaveBeenCalled();
    expect(onInvalidMessage).toHaveBeenCalledTimes(1);
    expect(onInvalidMessage).toHaveBeenCalledWith({ type: 'NOPE' });
    expect(errSpy).toHaveBeenCalled();
    expect(session.isFinished()).toBe(true);
    expect(port.disconnect).toHaveBeenCalled();
  });

  it('ignores messages once stale or already finished', () => {
    installPort();
    const onDecision = vi.fn();
    createSingleScanPortSession({ isStale: () => true, onDecision });
    port.onMessage._emit({ type: 'SCAN_RESULT', phase: 'final', result: { ok: true } });
    expect(onDecision).not.toHaveBeenCalled();

    const onDecision2 = vi.fn();
    const session2 = createSingleScanPortSession({ onDecision: onDecision2 });
    session2.finish();
    port.onMessage._emit({ type: 'SCAN_RESULT', phase: 'final', result: { ok: true } });
    expect(onDecision2).not.toHaveBeenCalled();
  });

  it('treats a mid-Phase-B disconnect like a timeout instead of onDisconnect', () => {
    vi.useFakeTimers();
    installPort();
    const onDecision = vi.fn();
    const onPhaseBTimeout = vi.fn();
    const onDisconnect = vi.fn();
    createSingleScanPortSession({ onDecision, onPhaseBTimeout, onDisconnect });

    port.onMessage._emit({
      type: 'SCAN_RESULT',
      phase: 'partial',
      result: { ok: true, asyncPeersPending: true },
    });
    port.onDisconnect._emit();

    expect(onPhaseBTimeout).toHaveBeenCalledTimes(1);
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it('calls onDisconnect for a plain (non Phase B) disconnect', () => {
    installPort();
    const onDecision = vi.fn();
    const onDisconnect = vi.fn();
    createSingleScanPortSession({ onDecision, onDisconnect });

    port.onDisconnect._emit();

    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });

  it('still calls onDisconnect once when stale so clients can clear timers', () => {
    installPort();
    const onDecision = vi.fn();
    const onDisconnect = vi.fn();
    const onPhaseBTimeout = vi.fn();
    createSingleScanPortSession({
      isStale: () => true,
      onDecision,
      onDisconnect,
      onPhaseBTimeout,
    });

    port.onDisconnect._emit();

    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(onPhaseBTimeout).not.toHaveBeenCalled();
  });

  it('onDisconnect after finish is a no-op', () => {
    installPort();
    const onDecision = vi.fn();
    const onDisconnect = vi.fn();
    const session = createSingleScanPortSession({ onDecision, onDisconnect });
    session.finish();
    port.onDisconnect._emit();
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it('postScan throw triggers onDisconnect and finishes the session', () => {
    installPort();
    const onDecision = vi.fn();
    const onDisconnect = vi.fn();
    const session = createSingleScanPortSession({ onDecision, onDisconnect });
    port.postMessage.mockImplementation(() => {
      throw new Error('Attempting to use a disconnected port object');
    });
    session.postScan({ payload: '1.1.1.1' });
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(session.isFinished()).toBe(true);
  });
});
