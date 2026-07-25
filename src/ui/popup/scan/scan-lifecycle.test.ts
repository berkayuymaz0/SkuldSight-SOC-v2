/**
 * @vitest-environment happy-dom
 */
// scan-lifecycle iptal yardımcıları birim testleri.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dom, popupState } from '@/ui/popup/state';

import {
  cancelInFlightScans,
  clearSingleScanTimer,
} from './scan-lifecycle';

describe('scan-lifecycle', () => {
  beforeEach(() => {
    popupState.scanSessionId = 3;
    popupState.singleScanPort = null;
    popupState.batchPort = null;
    popupState.singleScanTimer = null;
    popupState.batchUserCancelled = true;
    if (!dom.btnBatchStop) {
      dom.btnBatchStop = document.createElement('button');
    }
    dom.btnBatchStop.hidden = false;
    dom.btnBatchStop.disabled = false;
    if (!dom.batchWrap) {
      dom.batchWrap = document.createElement('div');
    }
    dom.batchWrap.hidden = false;
    if (!dom.btnScan) {
      dom.btnScan = document.createElement('button');
    }
    dom.btnScan.disabled = true;
    dom.btnScan.classList.add('is-loading');
    dom.btnScan.setAttribute('aria-busy', 'true');
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('cancelInFlightScans bumps session and clears UI', () => {
    const singleDisconnect = vi.fn();
    const batchDisconnect = vi.fn();
    popupState.singleScanPort = { disconnect: singleDisconnect } as unknown as chrome.runtime.Port;
    popupState.batchPort = { disconnect: batchDisconnect } as unknown as chrome.runtime.Port;
    popupState.singleScanTimer = window.setTimeout(() => undefined, 60_000);

    cancelInFlightScans();

    expect(popupState.scanSessionId).toBe(4);
    expect(popupState.singleScanPort).toBeNull();
    expect(popupState.batchPort).toBeNull();
    expect(popupState.singleScanTimer).toBeNull();
    expect(singleDisconnect).toHaveBeenCalledTimes(1);
    expect(batchDisconnect).toHaveBeenCalledTimes(1);
    expect(dom.btnBatchStop?.hidden).toBe(true);
    expect(dom.batchWrap?.hidden).toBe(true);
    expect(popupState.batchUserCancelled).toBe(false);
    expect(dom.btnScan?.disabled).toBe(false);
    expect(dom.btnScan?.classList.contains('is-loading')).toBe(false);
    expect(dom.btnScan?.getAttribute('aria-busy')).toBe('false');
  });

  it('clearSingleScanTimer respects session scope', () => {
    popupState.singleScanTimerSessionId = 9;
    popupState.singleScanTimer = window.setTimeout(() => undefined, 60_000);
    clearSingleScanTimer(8);
    expect(popupState.singleScanTimer).not.toBeNull();
    clearSingleScanTimer(9);
    expect(popupState.singleScanTimer).toBeNull();
  });
});
