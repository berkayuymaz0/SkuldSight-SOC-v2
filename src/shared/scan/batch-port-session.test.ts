import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBatchScanPortSession } from './batch-port-session';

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
    name: 'vt-batch',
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

describe('createBatchScanPortSession', () => {
  let port: FakePort;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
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

  it('delivers valid BATCH_LINE / DONE / ERROR', () => {
    installPort();
    const onMessage = vi.fn();
    createBatchScanPortSession({ onMessage });
    port.onMessage._emit({ type: 'BATCH_LINE', index: 0, result: { ok: true } });
    port.onMessage._emit({ type: 'BATCH_DONE' });
    port.onMessage._emit({ type: 'BATCH_ERROR', error: 'x' });
    expect(onMessage).toHaveBeenCalledTimes(3);
  });

  it('drops invalid wire, calls onInvalidMessage, and disconnects', () => {
    installPort();
    const onMessage = vi.fn();
    const onInvalidMessage = vi.fn();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    createBatchScanPortSession({ onMessage, onInvalidMessage });
    port.onMessage._emit({ type: 'NOPE' });
    expect(onMessage).not.toHaveBeenCalled();
    expect(onInvalidMessage).toHaveBeenCalledTimes(1);
    expect(port.disconnect).toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalled();
  });

  it('ignores messages after finish / when stale', () => {
    installPort();
    const onMessage = vi.fn();
    const session = createBatchScanPortSession({
      isStale: () => true,
      onMessage,
    });
    port.onMessage._emit({ type: 'BATCH_LINE', index: 0 });
    expect(onMessage).not.toHaveBeenCalled();

    const onMessage2 = vi.fn();
    const session2 = createBatchScanPortSession({ onMessage: onMessage2 });
    session2.finish();
    port.onMessage._emit({ type: 'BATCH_DONE' });
    // finish disconnects; listener still may fire — finished flag drops
    expect(onMessage2).not.toHaveBeenCalled();
    expect(session.port).toBeDefined();
  });

  it('onDisconnect after finish is a no-op', () => {
    installPort();
    const onDisconnect = vi.fn();
    const session = createBatchScanPortSession({ onMessage: () => {}, onDisconnect });
    session.finish();
    port.onDisconnect._emit();
    expect(onDisconnect).not.toHaveBeenCalled();
  });
});
