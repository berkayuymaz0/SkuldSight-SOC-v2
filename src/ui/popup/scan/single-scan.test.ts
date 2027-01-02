/**
 * @vitest-environment happy-dom
 */
// Escape and the compact bar never stop a running batch; only the Stop button does.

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
  closeResult: vi.fn(),
  forgetPinnedResult: vi.fn(),
  renderResult: vi.fn(),
  dismissScanResultView: vi.fn(),
  stopQueuePoll: vi.fn(),
}));

const showVulnTab = vi.hoisted(() => vi.fn());
vi.mock('@/ui/popup/vulns/show', () => ({ showVulnTab }));

vi.mock('./file-input', () => ({
  setFileActionMode: vi.fn(),
  syncBatchDownloadButton: vi.fn(),
  validateBatchLines: vi.fn(() => ({ ok: true })),
}));

const isScanBusy = vi.fn(() => false);

vi.mock('@/ui/popup/helpers', () => ({
  syncScanResultOpenClass: vi.fn(),
  setScanInputExpanded: vi.fn(),
  showInputError: vi.fn(),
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
import { forgetPinnedResult } from '@/ui/popup/result';
import { showInputError } from '@/ui/popup/helpers';
import { closeResultAndCancel, expandScanInput, handleEscape, runScan } from './single-scan';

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

  it('only unfolds the input while a batch is running', () => {
    dom.btnBatchStop!.hidden = false;
    expandScanInput();
    expect(stopBatchScan).not.toHaveBeenCalled();
    expect(dismissScanResultView).not.toHaveBeenCalled();
    expect(dom.batchWrap?.hidden).toBe(false);
  });

  it('calls stopSingleScan when single Stop is visible', () => {
    dom.btnBatchStop!.hidden = true;
    setSingleStopRunning(true);
    expandScanInput();
    expect(stopSingleScan).toHaveBeenCalledTimes(1);
    expect(stopBatchScan).not.toHaveBeenCalled();
    expect(cancelInFlightScans).not.toHaveBeenCalled();
    expect(dismissScanResultView).toHaveBeenCalled();
    expect(dom.btnSingleStop?.hidden).toBe(true);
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

describe('a CVE in the scan box', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dom.input = document.createElement('textarea');
  });

  it('opens in the Heimdal tab and leaves the field empty', () => {
    dom.input!.value = ' cve-2024-3400 ';
    runScan();
    expect(showVulnTab).toHaveBeenCalledWith('CVE-2024-3400');
    expect(dom.input!.value).toBe('');
    expect(runSingleScan).not.toHaveBeenCalled();
    expect(showInputError).not.toHaveBeenCalled();
  });

  it('does not change a bulk scan', () => {
    dom.input!.value = 'CVE-2024-3400\n8.8.8.8';
    runScan();
    expect(showVulnTab).not.toHaveBeenCalled();
    expect(runBatchScan).toHaveBeenCalled();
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

  it('starts a scan for independent providers without a VT key', () => {
    popupState.vtKeyReady = false;
    runScan();
    expect(runSingleScan).toHaveBeenCalledTimes(1);
  });

  it('starts a single scan when idle', () => {
    runScan();
    expect(runSingleScan).toHaveBeenCalledTimes(1);
  });

  it('keeps the input open and names the value when it is not an IoC', () => {
    dom.input!.value = 'not-an-ioc';
    runScan();
    expect(runSingleScan).not.toHaveBeenCalled();
    const source = vi.mocked(showInputError).mock.calls[0]![0] as () => string;
    expect(source()).toContain('not-an-ioc');
  });

  it('refuses a private IP before scanning', () => {
    dom.input!.value = '10.0.0.1';
    runScan();
    expect(runSingleScan).not.toHaveBeenCalled();
    expect(showInputError).toHaveBeenCalledTimes(1);
  });

  it('splits a one-line list and scans repeats once', () => {
    dom.input!.value = '8.8.8.8, 1.1.1.1; 8.8.8.8';
    runScan();
    expect(runBatchScan).toHaveBeenCalledWith(['8.8.8.8', '1.1.1.1'], expect.any(Number));
    expect(popupState.batchDuplicates).toBe(1);
  });
});

describe('Escape and close', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isScanBusy.mockReturnValue(false);
    dom.resultWrap = document.createElement('section');
    dom.btnBatchStop!.hidden = true;
    setSingleStopRunning(false);
    popupState.activeTab = 'scan';
    popupState.batchDetailOpen = false;
  });

  it('closes a finished result and forgets the pinned copy', () => {
    expect(handleEscape()).toBe(true);
    expect(forgetPinnedResult).toHaveBeenCalledTimes(1);
  });

  it('does nothing on the News tab or while a scan runs', () => {
    popupState.activeTab = 'news';
    expect(handleEscape()).toBe(false);
    popupState.activeTab = 'scan';
    dom.btnBatchStop!.hidden = false;
    expect(handleEscape()).toBe(false);
    dom.btnBatchStop!.hidden = true;
    setSingleStopRunning(true);
    expect(handleEscape()).toBe(false);
    expect(dismissScanResultView).not.toHaveBeenCalled();
  });

  it('X on a batch line detail goes back to the list instead of cancelling', () => {
    popupState.batchDetailOpen = true;
    dom.batchWrap!.hidden = true;
    closeResultAndCancel();
    expect(dom.batchWrap?.hidden).toBe(false);
    expect(popupState.batchDetailOpen).toBe(false);
    expect(cancelInFlightScans).not.toHaveBeenCalled();
    expect(forgetPinnedResult).not.toHaveBeenCalled();
  });
});
