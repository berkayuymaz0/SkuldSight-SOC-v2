/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cs, type IocMark } from './state';
import { inlineCacheKey } from './content-utils';

const mocks = vi.hoisted(() => ({
  wake: vi.fn(), connect: vi.fn(), render: vi.fn(), disconnect: vi.fn(), cached: vi.fn(),
}));
vi.mock('./send-to-background', () => ({ sendToBackground: mocks.wake }));
vi.mock('./panel/note-line', () => ({ showPanelNote: vi.fn() }));
vi.mock('./page-ioc', () => ({ ct: (key: string) => key, inlineCacheKey, applyMarkRiskStateForAll: vi.fn() }));
vi.mock('./highlight/hover-chip', () => ({ refreshHoverChipIfShowing: vi.fn() }));
vi.mock('@/shared/scan/port-session', () => ({ createSingleScanPortSession: mocks.connect }));
vi.mock('./panel/index', () => ({
  attachPanelHandlers: vi.fn(), disconnectInlineScanPort: mocks.disconnect,
  ensureDomainPanel: () => document.createElement('div'), inlineScanCacheSet: vi.fn(),
  inlineScanCacheGet: mocks.cached, isPanelDismissedForCurrentScan: () => false,
  panelDisplayLabel: (_kind: string, value: string) => value, positionPanelNearMark: vi.fn(),
  renderPanelError: vi.fn(), renderPanelLoading: vi.fn(), renderPanelResult: mocks.render,
}));
const bumpSession = vi.hoisted(() => vi.fn());
vi.mock('@/shared/scan/port-session-cancel', () => ({
  bumpSessionAndDisconnect: (opts: {
    bumpSession: () => void;
    takePort: () => { disconnect: () => void } | null | undefined;
  }) => {
    bumpSession();
    opts.bumpSession();
    const port = opts.takePort();
    port?.disconnect();
  },
}));
import { showCachedOrScanPanel } from './inline-scan';

// The chip refresh is a lazy import; without this it can load after the test page is gone.
afterEach(() => vi.dynamicImportSettled());

describe('cached panel navigation', () => {
  beforeEach(() => { vi.clearAllMocks(); cs.inlineScanGeneration = 0; cs.inlineScanSessionCleanup = null; cs.inlineScanPort = null; });

  it('invalidates a previous live scan when opening another cached IOC', () => {
    const cached = { ok: true, ioc: 'cached.example' };
    mocks.cached.mockReturnValue(cached);
    const generation = cs.inlineScanGeneration;
    showCachedOrScanPanel({ kind: 'domain', value: 'cached.example' } as IocMark);
    expect(cs.inlineScanGeneration).toBeGreaterThan(generation);
    expect(bumpSession).toHaveBeenCalledOnce();
    expect(cs.panelLastScanResult).toBe(cached);
    expect(mocks.render).toHaveBeenCalledWith(expect.anything(), 'cached.example', cached, 'domain');
  });

  it('does not connect a previous scan after its delayed worker wake completes', async () => {
    let wake!: () => void;
    mocks.wake.mockReturnValue(new Promise<void>(resolve => { wake = resolve; }));
    mocks.cached.mockReturnValueOnce(undefined).mockReturnValueOnce({ ok: true, ioc: 'cached.example' });
    showCachedOrScanPanel({ kind: 'domain', value: 'slow.example' } as IocMark);
    showCachedOrScanPanel({ kind: 'domain', value: 'cached.example' } as IocMark);
    wake();
    await Promise.resolve();
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(cs.panelLastScanResult?.ioc).toBe('cached.example');
  });

  it('handles a rejected worker wake after cached navigation without an unhandled rejection', async () => {
    mocks.wake.mockRejectedValueOnce(new Error('Extension context invalidated'));
    mocks.cached.mockReturnValueOnce(undefined).mockReturnValueOnce({ ok: true, ioc: 'cached.example' });
    showCachedOrScanPanel({ kind: 'domain', value: 'slow.example' } as IocMark);
    showCachedOrScanPanel({ kind: 'domain', value: 'cached.example' } as IocMark);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(cs.panelLastScanResult?.ioc).toBe('cached.example');
  });
});

it('returns marks from "scanning" to unknown when the scan is dropped before a result', () => {
  mocks.wake.mockReturnValue(new Promise<void>(() => {}));
  mocks.cached.mockReturnValue(undefined);
  const mark = { kind: 'domain', value: 'slow.example', state: 'unknown' } as IocMark;
  cs.iocMarks.push(mark);
  showCachedOrScanPanel(mark);
  expect(mark.state).toBe('pending');
  cs.inlineScanSessionCleanup?.();
  expect(mark.state).toBe('unknown');
  cs.iocMarks.length = 0;
});

it.each([
  ['the extension was updated under the page', undefined, 'errorExtensionReloaded'],
  ['the connection failed for another reason', 'ext-id', 'errorExtension'],
])('explains a failed connection: %s', async (_name, id, errorKey) => {
  vi.stubGlobal('chrome', { runtime: { id } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    mocks.wake.mockResolvedValue(undefined);
    mocks.cached.mockReturnValue(undefined);
    mocks.connect.mockImplementationOnce(() => { throw new Error('Extension context invalidated.'); });
    const { renderPanelError } = await import('./panel/index');
    vi.mocked(renderPanelError).mockClear();
    showCachedOrScanPanel({ kind: 'domain', value: 'orphan.example' } as IocMark);
    await vi.waitFor(() =>
      expect(renderPanelError).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ errorKey })),
    );
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});
