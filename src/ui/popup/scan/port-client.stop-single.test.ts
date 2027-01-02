/**
 * @vitest-environment happy-dom
 */
// stopSingleScan — port disconnect + soft pending finalize

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const showCopyToast = vi.fn();
const renderResult = vi.fn();
const stopQueuePoll = vi.fn();
const updateQueueBadge = vi.fn();
const setLoading = vi.fn();
const mountPeerSlots = vi.fn();
const renderPeerThreatCards = vi.fn();
const renderThreatDashboard = vi.fn();
const renderHeroFromPayload = vi.fn();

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
  syncScanResultOpenClass: vi.fn(),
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

vi.mock('@/ui/popup/result/threat', () => ({
  mountPeerSlots: (...args: unknown[]) => mountPeerSlots(...args),
  renderPeerThreatCards: (...args: unknown[]) => renderPeerThreatCards(...args),
  renderHeroFromPayload: (...args: unknown[]) => renderHeroFromPayload(...args),
  renderThreatDashboard: (...args: unknown[]) => renderThreatDashboard(...args),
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
import { clearSingleScanTimer, setSingleStopRunning } from './scan-lifecycle';
import { runSingleScan, stopSingleScan } from './port-client';

describe('stopSingleScan', () => {
  afterEach(() => {
    clearSingleScanTimer();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.surface;
  });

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

  it('no-ops when Stop is idle/hidden', () => {
    setSingleStopRunning(false);
    const disconnect = vi.fn();
    popupState.singleScanPort = { disconnect } as unknown as chrome.runtime.Port;
    stopSingleScan();
    expect(disconnect).not.toHaveBeenCalled();
    expect(popupState.scanSessionId).toBe(10);
  });

  it('bumps session, disconnects port, hides Stop, clears loading, toasts', () => {
    const disconnect = vi.fn();
    popupState.singleScanPort = { disconnect } as unknown as chrome.runtime.Port;
    popupState.singleScanTimer = window.setTimeout(() => undefined, 60_000);

    stopSingleScan();

    expect(popupState.scanSessionId).toBe(11);
    expect(popupState.singleScanPort).toBeNull();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(dom.btnSingleStop?.hidden).toBe(true);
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
    expect(rendered.peerSlots.usom.errorKey).toBe('errorPeerStopped');
    expect(popupState.lastResultPayload?.peerSlots?.usom?.status).toBe('skipped');
  });

  it.each(['popup', 'sidepanel'])('initializes the result card on the first partial in %s, then updates peers incrementally', async (surface) => {
    vi.useFakeTimers();
    document.documentElement.dataset.surface = surface;
    dom.resultWrap = document.createElement('div');
    dom.resultCard = document.createElement('div');
    let onMessage: ((msg: unknown) => void) | undefined;
    const port = {
      postMessage: vi.fn(), disconnect: vi.fn(),
      onMessage: { addListener: (fn: (msg: unknown) => void) => { onMessage = fn; } },
      onDisconnect: { addListener: vi.fn() },
    };
    vi.stubGlobal('chrome', { runtime: { connect: vi.fn(() => port) } });
    runSingleScan('test.example', popupState.scanSessionId);
    await Promise.resolve();
    expect(dom.resultWrap.hidden).toBe(true);
    const partial = {
      ok: true, ioc: 'test.example', iocKind: 'domain', pendingPeers: ['usom'], asyncPeersPending: true,
      peerSlots: {
        threatfox: { status: 'ok', detail: { ok: true, found: true, matches: [] } },
        usom: { status: 'pending' },
      },
    };
    onMessage?.({ type: 'SCAN_RESULT', phase: 'partial', result: partial });
    expect(renderResult).toHaveBeenCalledExactlyOnceWith(partial, { preserveScroll: false });
    expect(dom.btnScan?.disabled).toBe(true);
    expect(dom.btnSingleStop?.hidden).toBe(false);
    expect(mountPeerSlots).not.toHaveBeenCalled();

    onMessage?.({ type: 'SCAN_RESULT', phase: 'partial', result: partial });
    expect(renderResult).toHaveBeenCalledTimes(1);
    expect(mountPeerSlots).not.toHaveBeenCalled();
    expect(renderPeerThreatCards).not.toHaveBeenCalled();
    expect(renderThreatDashboard).toHaveBeenCalledExactlyOnceWith(partial, {
      streamPartial: true,
    });
    expect(renderHeroFromPayload).toHaveBeenCalled();

    const final = { ...partial, pendingPeers: [], asyncPeersPending: false, peerSlots: { threatfox: partial.peerSlots.threatfox, usom: { status: 'ok' } } };
    onMessage?.({ type: 'SCAN_RESULT', phase: 'final', result: final });
    expect(renderResult).toHaveBeenLastCalledWith(final, { preserveScroll: true });
    expect(renderResult).toHaveBeenCalledTimes(2);
    expect(dom.btnScan?.disabled).toBe(false);
    expect(dom.btnSingleStop?.hidden).toBe(true);
    expect(port.disconnect).toHaveBeenCalled();
  });
});
