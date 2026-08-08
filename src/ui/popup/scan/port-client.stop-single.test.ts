/**
 * @vitest-environment happy-dom
 */
// stopSingleScan — port disconnect + soft pending finalize

import { beforeEach, describe, expect, it, vi } from 'vitest';

const showCopyToast = vi.fn();
const renderResult = vi.fn();
const stopQueuePoll = vi.fn();
const updateQueueBadge = vi.fn();
const setLoading = vi.fn();

vi.mock('@/ui/popup/helpers', () => ({
  appendFragment: vi.fn(),
  clearElement: vi.fn(),
  collapseScanInput: vi.fn(),
  hideError: vi.fn(),
  resolveErrorMessage: vi.fn(() => 'err'),
  setLoading: (...args: unknown[]) => setLoading(...args),
  setScanInputExpanded: vi.fn(),
  showCopyToast: (...args: unknown[]) => showCopyToast(...args),
  showError: vi.fn(),
  wakeServiceWorkerThen: vi.fn(async () => null),
  updateScanCompactPreview: vi.fn(),
}));

vi.mock('@/ui/popup/result', () => ({
  renderResult: (...args: unknown[]) => renderResult(...args),
  startQueuePoll: vi.fn(),
  stopQueuePoll: (...args: unknown[]) => stopQueuePoll(...args),
  threatLabelFromLevel: vi.fn(() => 'clean'),
  updateQueueBadge: (...args: unknown[]) => updateQueueBadge(...args),
}));

vi.mock('./batch-csv', () => ({
  appendBatchExportRow: vi.fn(),
  appendBatchSummaryRowFromMessage: vi.fn(),
  initBatchExport: vi.fn(),
  resetBatchExport: vi.fn(),
  setBatchLineStatus: vi.fn(),
}));

vi.mock('./batch-history', () => ({
  loadRecentList: vi.fn(),
  saveBatchSummary: vi.fn(),
}));

vi.mock('./file-input', () => ({
  setFileActionMode: vi.fn(),
  syncBatchDownloadButton: vi.fn(),
}));

vi.mock('@/ui/popup/helpers/scan-form', () => ({
  updateScanCompactPreview: vi.fn(),
}));

import { dom, popupState } from '@/ui/popup/state';
import { setSingleStopRunning } from './scan-lifecycle';
import { stopSingleScan } from './port-client';

describe('stopSingleScan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    popupState.scanSessionId = 10;
    popupState.singleScanPort = null;
    popupState.singleScanTimer = null;
    popupState.singleUserCancelled = false;
    popupState.lastResultPayload = null;
    if (!dom.btnSingleStop) {
      dom.btnSingleStop = document.createElement('button');
    }
    if (!dom.btnScan) {
      dom.btnScan = document.createElement('button');
    }
    setSingleStopRunning(true);
    setLoading.mockImplementation((on: boolean) => {
      if (dom.btnScan) {
        dom.btnScan.disabled = on;
        dom.btnScan.classList.toggle('is-loading', on);
        dom.btnScan.setAttribute('aria-busy', on ? 'true' : 'false');
      }
    });
    dom.btnScan.disabled = true;
    dom.btnScan.classList.add('is-loading');
    dom.btnScan.setAttribute('aria-busy', 'true');
  });

  it('no-ops when Stop is reserved/idle', () => {
    setSingleStopRunning(false);
    const disconnect = vi.fn();
    popupState.singleScanPort = { disconnect } as unknown as chrome.runtime.Port;
    stopSingleScan();
    expect(disconnect).not.toHaveBeenCalled();
    expect(popupState.scanSessionId).toBe(10);
  });

  it('bumps session, disconnects port, reserves Stop, clears loading, toasts', () => {
    const disconnect = vi.fn();
    popupState.singleScanPort = { disconnect } as unknown as chrome.runtime.Port;
    popupState.singleScanTimer = window.setTimeout(() => undefined, 60_000);

    stopSingleScan();

    expect(popupState.scanSessionId).toBe(11);
    expect(popupState.singleScanPort).toBeNull();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(dom.btnSingleStop?.classList.contains('is-slot-reserved')).toBe(true);
    expect(setLoading).toHaveBeenCalledWith(false);
    expect(popupState.singleScanTimer).toBeNull();
    expect(popupState.singleUserCancelled).toBe(false);
    expect(showCopyToast).toHaveBeenCalled();
    expect(stopQueuePoll).toHaveBeenCalled();
    expect(renderResult).not.toHaveBeenCalled();
  });

  it('soft-finalizes pending peers and keeps the result card', () => {
    const disconnect = vi.fn();
    popupState.singleScanPort = { disconnect } as unknown as chrome.runtime.Port;
    popupState.lastResultPayload = {
      ok: true,
      ioc: '1.2.3.4',
      pendingPeers: ['usom'],
      asyncPeersPending: true,
      peerSlots: {
        vt: { status: 'ok' },
        usom: { status: 'pending' },
      },
    } as typeof popupState.lastResultPayload;

    stopSingleScan();

    expect(renderResult).toHaveBeenCalledTimes(1);
    const rendered = renderResult.mock.calls[0]![0] as {
      pendingPeers: string[];
      asyncPeersPending: boolean;
      peerSlots: { usom: { status: string; errorKey?: string } };
    };
    expect(rendered.pendingPeers).toEqual([]);
    expect(rendered.asyncPeersPending).toBe(false);
    expect(rendered.peerSlots.usom.status).toBe('skipped');
    expect(rendered.peerSlots.usom.errorKey).toBeUndefined();
    expect(popupState.lastResultPayload?.peerSlots?.usom?.status).toBe('skipped');
  });
});
