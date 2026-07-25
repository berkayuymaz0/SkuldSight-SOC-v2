// runScanWithSideEffects abort / history yan etki birim testleri.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const persistSingleScanSuccess = vi.fn();
const recordScanStat = vi.fn();
const runScanPrepared = vi.fn();
const detectIoc = vi.fn();

vi.mock('@/core/ioc/detect', () => ({
  detectIoc: (v: string) => detectIoc(v),
}));

vi.mock('@/services/analytics', () => ({
  analyticsEntryFromPayload: (p: unknown) => p,
  persistSingleScanSuccess: (...args: unknown[]) => persistSingleScanSuccess(...args),
  recordScanStat: (...args: unknown[]) => recordScanStat(...args),
}));

vi.mock('@/services/scan/orchestrator', () => ({
  runScanPrepared: (...args: unknown[]) => runScanPrepared(...args),
  runScanPreparedStreaming: vi.fn(),
  completeAsyncScanPeers: vi.fn(async (r: unknown) => r),
}));

vi.mock('@/services/rate-limiter', () => ({
  getTotalQueueDepth: () => 0,
  scanQueueDepth: () => 0,
}));

vi.mock('@/services/storage', () => ({
  getContentSettings: vi.fn(),
}));

vi.mock('@/services/settings/uimode', () => ({
  isContextMenuScanSource: () => false,
  isExternalScanPersistSource: () => false,
  notifyContextMenuScanOutcome: vi.fn(),
  persistContextScanResult: vi.fn(),
}));

vi.mock('./feed-message-handlers', () => ({
  registerFeedMessageHandlers: vi.fn(),
}));
vi.mock('./history-message-handlers', () => ({
  registerHistoryMessageHandlers: vi.fn(),
}));
vi.mock('./scan-message-handlers', () => ({
  registerScanMessageHandlers: vi.fn(),
}));
vi.mock('./message-handler-registry', () => ({
  registerMessageHandler: vi.fn(),
}));

vi.mock('@/shared/log-background-error', () => ({
  logBackgroundError: vi.fn(),
}));

import { runScanWithSideEffects, scanErrorResult } from '@/services/scan';

describe('messages side effects', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    detectIoc.mockReturnValue({ kind: 'domain', value: 'example.com' });
    runScanPrepared.mockResolvedValue({
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      threatLevel: 'clean',
    });
  });

  it('scanErrorResult maps thrown shapes', () => {
    const err = Object.assign(new Error('boom'), {
      errorKey: 'errorScanFailed',
      errorVars: { a: 1 },
    });
    expect(scanErrorResult(err)).toEqual({
      ok: false,
      error: 'boom',
      errorKey: 'errorScanFailed',
      errorVars: { a: 1 },
    });
  });

  it('scanErrorResult defaults errorKey to errorScanFailed', () => {
    expect(scanErrorResult(new Error('nope')).errorKey).toBe('errorScanFailed');
  });

  it('skips history when signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await runScanWithSideEffects('example.com', 'popup', { signal: controller.signal });
    expect(persistSingleScanSuccess).not.toHaveBeenCalled();
    expect(recordScanStat).not.toHaveBeenCalled();
  });

  it('persists successful popup scans when not aborted', async () => {
    await runScanWithSideEffects('example.com', 'popup', {});
    expect(persistSingleScanSuccess).toHaveBeenCalledTimes(1);
  });

  it('returns ok scan result even when persist throws', async () => {
    persistSingleScanSuccess.mockRejectedValueOnce(new Error('quota'));
    const result = await runScanWithSideEffects('example.com', 'popup', {});
    expect(result.ok).toBe(true);
    expect(result.ioc).toBe('example.com');
    expect(result.persistError).toBe(true);
  });
});
