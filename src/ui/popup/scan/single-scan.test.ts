/**
 * @vitest-environment happy-dom
 */
// Escape / collapse must cancel an active batch (Stop visible) before dismissing UI.

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./port-client', async () => {
  const actual = await vi.importActual<typeof import('./port-client')>('./port-client');
  return {
    ...actual,
    stopBatchScan: vi.fn(),
    stopSingleScan: vi.fn(),
    runBatchScan: vi.fn(),
    runSingleScan: vi.fn(),
  };
});

vi.mock('@/ui/popup/result', () => ({
  dismissScanResultView: vi.fn(),
  stopQueuePoll: vi.fn(),
}));

vi.mock('./file-input', () => ({
  setFileActionMode: vi.fn(),
  validateBatchLines: vi.fn(() => ({ ok: true })),
}));

const isScanBusy = vi.fn(() => false);

vi.mock('@/ui/popup/helpers', () => ({
  setScanInputExpanded: vi.fn(),
  showError: vi.fn(),
  isScanBusy: () => isScanBusy(),
}));

vi.mock('./scan-lifecycle', async () => {
  const actual = await vi.importActual<typeof import('./scan-lifecycle')>('./scan-lifecycle');
  return {
    ...actual,
    cancelInFlightScans: vi.fn(),
  };
});

import { dom, popupState } from '@/ui/popup/state';
import { dismissScanResultView } from '@/ui/popup/result';
import { runBatchScan, runSingleScan, stopBatchScan, stopSingleScan } from './port-client';
import { cancelInFlightScans, setSingleStopRunning } from './scan-lifecycle';
import { expandScanInput, runScan } from './single-scan';

describe('expandScanInput', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!dom.btnBatchStop) {
      dom.btnBatchStop = document.createElement('button');
    }
    if (!dom.btnSingleStop) {
      dom.btnSingleStop = document.createElement('button');
    }
    if (!dom.batchWrap) {
      dom.batchWrap = document.createElement('div');
    }
    if (!dom.btnBatchDownload) {
      dom.btnBatchDownload = document.createElement('button');
    }
    if (!dom.input) {
      dom.input = document.createElement('textarea');
    }
    dom.btnBatchStop.hidden = true;
    dom.btnBatchStop.disabled = true;
    setSingleStopRunning(false);
    dom.batchWrap.hidden = false;
    dom.btnBatchDownload.hidden = true;
  });

  it('calls stopBatchScan when batch Stop is visible', () => {
    dom.btnBatchStop!.hidden = false;
    expandScanInput();
    expect(stopBatchScan).toHaveBeenCalledTimes(1);
    expect(stopSingleScan).not.toHaveBeenCalled();
    expect(cancelInFlightScans).not.toHaveBeenCalled();
    expect(dismissScanResultView).toHaveBeenCalled();
    expect(dom.btnBatchStop?.hidden).toBe(true);
  });

  it('calls stopSingleScan when single Stop is visible', () => {
    dom.btnBatchStop!.hidden = true;
    setSingleStopRunning(true);
    expandScanInput();
    expect(stopSingleScan).toHaveBeenCalledTimes(1);
    expect(stopBatchScan).not.toHaveBeenCalled();
    expect(cancelInFlightScans).not.toHaveBeenCalled();
    expect(dismissScanResultView).toHaveBeenCalled();
    expect(dom.btnSingleStop?.classList.contains('is-slot-reserved')).toBe(true);
  });

  it('cancels in-flight work when both Stop buttons are idle', () => {
    dom.btnBatchStop!.hidden = true;
    setSingleStopRunning(false);
    expandScanInput();
    expect(stopBatchScan).not.toHaveBeenCalled();
    expect(stopSingleScan).not.toHaveBeenCalled();
    expect(cancelInFlightScans).toHaveBeenCalledTimes(1);
    expect(dismissScanResultView).toHaveBeenCalled();
  });
});

describe('runScan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isScanBusy.mockReturnValue(false);
    popupState.vtKeyReady = true;
    if (!dom.input) {
      dom.input = document.createElement('textarea');
    }
    dom.input.value = '1.2.3.4';
  });

  it('no-ops while scan is busy', () => {
    isScanBusy.mockReturnValue(true);
    runScan();
    expect(runSingleScan).not.toHaveBeenCalled();
    expect(runBatchScan).not.toHaveBeenCalled();
  });

  it('no-ops when API key is not ready', () => {
    popupState.vtKeyReady = false;
    runScan();
    expect(runSingleScan).not.toHaveBeenCalled();
  });

  it('starts a single scan when idle', () => {
    runScan();
    expect(runSingleScan).toHaveBeenCalledTimes(1);
  });
});
