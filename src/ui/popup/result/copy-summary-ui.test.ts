/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { popupState, type ScanResultPayload } from '@/ui/popup/state';
import { PHASE_B_TIMEOUT_MS } from '@/shared/scan/timeouts';
const render = vi.hoisted(() => vi.fn());
vi.mock('./render-card', () => ({ renderResult: render }));
vi.mock('@/shared/storage-gateway', () => ({ storageRemove: vi.fn(async () => {}), storageGet: vi.fn(async () => ({})) }));
import { storageRemove } from '@/shared/storage-gateway';
import { consumePendingContextScan, forgetPinnedResult } from './copy-summary-ui';

describe('context result rendering', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.clearAllMocks();
    popupState.singleScanPort = null; popupState.batchPort = null;
    popupState.lastResultPayload = null;
    render.mockImplementation((payload: ScanResultPayload) => { popupState.lastResultPayload = payload; });
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });
  const payload: ScanResultPayload = {
    ok: false, ioc: 'example.com', iocKind: 'domain', errorKey: 'errorPeerTimeout',
    presentation: { ok: false, ioc: 'example.com', iocKind: 'domain', cards: [
      { id: 'vt', status: 'error', detail: null, errorKey: 'errorPeerTimeout' },
      { id: 'usom', status: 'pending', detail: null },
    ] },
  };
  it('shows a failed provider while another provider is still pending', () => {
    consumePendingContextScan({ payload, ts: Date.now() });
    expect(render).toHaveBeenCalledExactlyOnceWith(payload);
  });
  it.each(['singleScanPort', 'batchPort'] as const)('does not overwrite a surface owned by %s', key => {
    popupState[key] = {} as chrome.runtime.Port;
    consumePendingContextScan({ payload, ts: Date.now() });
    expect(render).not.toHaveBeenCalled();
  });

  it('does not bring back a result closed while it was still running', () => {
    popupState.lastResultPayload = payload;
    forgetPinnedResult();
    consumePendingContextScan({ payload, ts: Date.now() });
    vi.mocked(storageRemove).mockClear();
    const done: ScanResultPayload = { ok: true, ioc: 'example.com', iocKind: 'domain' };
    consumePendingContextScan({ payload: done, ts: Date.now() });
    expect(render).not.toHaveBeenCalled();
    expect(storageRemove).toHaveBeenCalledTimes(1);
    // A later scan of the same IoC is shown again.
    consumePendingContextScan({ payload: done, ts: Date.now() });
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('does not let an old context watchdog overwrite a newer history result', () => {
    consumePendingContextScan({ payload, ts: Date.now() });
    const newer: ScanResultPayload = { ok: true, ioc: 'new.example', iocKind: 'domain' };
    popupState.lastResultPayload = newer;
    render.mockClear();
    vi.advanceTimersByTime(PHASE_B_TIMEOUT_MS);
    expect(render).not.toHaveBeenCalled();
    expect(popupState.lastResultPayload).toBe(newer);
  });
});
