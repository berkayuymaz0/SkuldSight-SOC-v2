// handleScanInputStreaming — abort, synthetic final, skipPersist, partial persist errors.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const persistSingleScanSuccess = vi.fn();
const recordScanStat = vi.fn();
const persistContextScanResult = vi.fn();
const notifyContextMenuScanOutcome = vi.fn();
const runScanPreparedStreaming = vi.fn();
const detectIoc = vi.fn();
const writeScanSessionIntent = vi.fn();
const clearScanSessionIntent = vi.fn();
const logBackgroundError = vi.fn();

vi.mock('@/core/ioc/detect', () => ({
  detectIoc: (v: string) => detectIoc(v),
}));

vi.mock('@/services/analytics', () => ({
  analyticsEntryFromPayload: (p: unknown) => p,
  persistSingleScanSuccess: (...args: unknown[]) => persistSingleScanSuccess(...args),
  recordScanStat: (...args: unknown[]) => recordScanStat(...args),
}));

vi.mock('@/services/scan/orchestrator', () => ({
  runScanPreparedStreaming: (...args: unknown[]) => runScanPreparedStreaming(...args),
}));

vi.mock('@/services/settings/uimode', () => ({
  isContextMenuScanSource: (s: string) => s === 'context',
  isExternalScanPersistSource: (s: string) => s === 'content' || s === 'context',
  notifyContextMenuScanOutcome: (...args: unknown[]) => notifyContextMenuScanOutcome(...args),
  persistContextScanResult: (...args: unknown[]) => persistContextScanResult(...args),
}));

vi.mock('@/shared/scan/session-intent', () => ({
  writeScanSessionIntent: (...args: unknown[]) => writeScanSessionIntent(...args),
  clearScanSessionIntent: (...args: unknown[]) => clearScanSessionIntent(...args),
}));

vi.mock('@/shared/log-background-error', () => ({
  logBackgroundError: (...args: unknown[]) => logBackgroundError(...args),
}));

const storageGet = vi.fn();
vi.mock('@/services/storage', () => ({
  RECENT_HISTORY_KEY: 'vtRecentHistory',
  storageGet: (...args: unknown[]) => storageGet(...args),
}));

import {
  handleScanInputStreaming,
  persistFinalScanResult,
  persistPartialScanResult,
  publishRecentResult,
} from '@/services/scan/with-side-effects';

const okResult = {
  ok: true as const,
  ioc: '1.1.1.1',
  iocKind: 'ip' as const,
  threatLevel: 'clean' as const,
};

describe('handleScanInputStreaming', () => {
  it('does not let an older content scan overwrite a newer popup result', async () => {
    let finishOld!: () => void;
    let markStarted!: () => void;
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    const waiting = new Promise<void>(resolve => { finishOld = resolve; });
    runScanPreparedStreaming.mockImplementationOnce(async (_prepared, _opts, onProgress) => {
      await onProgress({ result: { ...okResult, pendingPeers: ['usom'] }, phase: 'partial', pendingPeers: ['usom'] });
      markStarted();
      await waiting;
      await onProgress({ result: okResult, phase: 'final', pendingPeers: [] });
      return okResult;
    }).mockImplementationOnce(async (_prepared, _opts, onProgress) => {
      const newer = { ...okResult, ioc: '8.8.8.8' };
      await onProgress({ result: newer, phase: 'final', pendingPeers: [] });
      return newer;
    });
    const older = handleScanInputStreaming('1.1.1.1', 'content');
    await started;
    await handleScanInputStreaming('8.8.8.8', 'popup');
    const writesBeforeOldFinal = persistContextScanResult.mock.calls.length;
    finishOld();
    await older;
    expect(persistContextScanResult).toHaveBeenCalledTimes(writesBeforeOldFinal);
    expect(persistContextScanResult).toHaveBeenLastCalledWith(expect.objectContaining({ ioc: '8.8.8.8' }), '8.8.8.8');
    // Both scans still belong in history; only the shared live view has latest-run ownership.
    expect(persistSingleScanSuccess).toHaveBeenCalledTimes(2);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    detectIoc.mockReturnValue({ kind: 'ip', value: '1.1.1.1' });
    writeScanSessionIntent.mockResolvedValue(undefined);
    clearScanSessionIntent.mockResolvedValue(undefined);
    persistContextScanResult.mockResolvedValue(undefined);
    persistSingleScanSuccess.mockResolvedValue(undefined);
  });

  it('skips final persist when aborted after a partial progress event', async () => {
    const ac = new AbortController();
    runScanPreparedStreaming.mockImplementation(
      async (
        _prepared: string,
        opts: { signal?: AbortSignal },
        onProgress: (p: {
          result: typeof okResult;
          phase: string;
          pendingPeers: string[];
        }) => Promise<void>,
      ) => {
        await onProgress({
          result: { ...okResult, asyncPeersPending: true } as typeof okResult & {
            asyncPeersPending: boolean;
          },
          phase: 'partial',
          pendingPeers: ['usom'],
        });
        ac.abort();
        expect(opts.signal?.aborted).toBe(true);
        return okResult;
      },
    );

    const onProgress = vi.fn();
    const result = await handleScanInputStreaming('1.1.1.1', 'popup', { signal: ac.signal }, onProgress);

    expect(result).toEqual(okResult);
    expect(persistSingleScanSuccess).not.toHaveBeenCalled();
    // Partial may have been scheduled before abort; final must not run.
    expect(clearScanSessionIntent).toHaveBeenCalled();
    expect(persistContextScanResult).toHaveBeenCalled();
  });

  it('terminalizes context when orchestrator throws AbortError', async () => {
    const ac = new AbortController();
    runScanPreparedStreaming.mockImplementation(
      async (
        _prepared: string,
        _opts: { signal?: AbortSignal },
        onProgress: (p: {
          result: typeof okResult;
          phase: string;
          pendingPeers: string[];
        }) => Promise<void>,
      ) => {
        await onProgress({
          result: { ...okResult, asyncPeersPending: true } as typeof okResult & {
            asyncPeersPending: boolean;
          },
          phase: 'partial',
          pendingPeers: ['usom'],
        });
        ac.abort();
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      },
    );

    await expect(
      handleScanInputStreaming('1.1.1.1', 'popup', { signal: ac.signal }, vi.fn()),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(persistContextScanResult).toHaveBeenCalled();
    expect(clearScanSessionIntent).toHaveBeenCalled();
  });

  it('synthesizes a final onProgress when orchestrator never emits final', async () => {
    runScanPreparedStreaming.mockImplementation(
      async (
        _prepared: string,
        _opts: unknown,
        onProgress: (p: {
          result: typeof okResult;
          phase: string;
          pendingPeers: string[];
        }) => Promise<void>,
      ) => {
        await onProgress({
          result: okResult,
          phase: 'partial',
          pendingPeers: [],
        });
        // No final phase — cache/zero-peer path
        return okResult;
      },
    );

    const onProgress = vi.fn();
    await handleScanInputStreaming('1.1.1.1', 'popup', {}, onProgress);

    const finals = onProgress.mock.calls.filter(([p]) => p.phase === 'final');
    expect(finals).toHaveLength(1);
    expect(finals[0]![0]).toEqual(
      expect.objectContaining({
        phase: 'final',
        pendingPeers: [],
        result: expect.objectContaining({
          ok: true,
          ioc: '1.1.1.1',
          asyncPeersPending: false,
        }),
      }),
    );
    expect(persistSingleScanSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        ok: true,
        ioc: '1.1.1.1',
        pendingPeers: [],
        asyncPeersPending: false,
      }),
    );
  });

  it('honors skipPersist (no partial or final context/history writes)', async () => {
    runScanPreparedStreaming.mockImplementation(
      async (
        _prepared: string,
        _opts: unknown,
        onProgress: (p: {
          result: typeof okResult;
          phase: string;
          pendingPeers: string[];
        }) => Promise<void>,
      ) => {
        await onProgress({ result: okResult, phase: 'partial', pendingPeers: ['usom'] });
        await onProgress({ result: okResult, phase: 'final', pendingPeers: [] });
        return okResult;
      },
    );

    await handleScanInputStreaming('1.1.1.1', 'content', { skipPersist: true }, vi.fn());

    expect(persistContextScanResult).not.toHaveBeenCalled();
    expect(persistSingleScanSuccess).not.toHaveBeenCalled();
  });

  it('swallows persistPartial errors and still returns the scan result', async () => {
    persistContextScanResult.mockRejectedValueOnce(new Error('quota'));
    runScanPreparedStreaming.mockImplementation(
      async (
        _prepared: string,
        _opts: unknown,
        onProgress: (p: {
          result: typeof okResult;
          phase: string;
          pendingPeers: string[];
        }) => Promise<void>,
      ) => {
        await onProgress({ result: okResult, phase: 'partial', pendingPeers: ['abuse'] });
        await onProgress({ result: okResult, phase: 'final', pendingPeers: [] });
        return okResult;
      },
    );

    const result = await handleScanInputStreaming('1.1.1.1', 'popup', {}, vi.fn());

    expect(result).toEqual(okResult);
    expect(logBackgroundError).toHaveBeenCalledWith('scan:persistPartial', expect.any(Error));
    expect(persistSingleScanSuccess).toHaveBeenCalledWith(okResult);
  });

  it('flags persistError on final history write failure without failing the scan', async () => {
    persistSingleScanSuccess.mockRejectedValueOnce(new Error('quota'));
    runScanPreparedStreaming.mockImplementation(
      async (
        _prepared: string,
        _opts: unknown,
        onProgress: (p: {
          result: typeof okResult;
          phase: string;
          pendingPeers: string[];
        }) => Promise<void>,
      ) => {
        await onProgress({ result: okResult, phase: 'final', pendingPeers: [] });
        return okResult;
      },
    );

    const onProgress = vi.fn();
    const result = await handleScanInputStreaming('1.1.1.1', 'popup', {}, onProgress);

    expect(result.persistError).toBe(true);
    expect(result.ok).toBe(true);
    expect(onProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: 'final',
        result: expect.objectContaining({ persistError: true }),
      }),
    );
    expect(logBackgroundError).toHaveBeenCalledWith('scan:persistFinal', expect.any(Error));
    expect(persistContextScanResult).toHaveBeenCalledWith(okResult, '1.1.1.1');
  });

  it('returns empty-ioc error without calling orchestrator', async () => {
    detectIoc.mockReturnValue({ kind: 'unknown', value: '' });
    const onProgress = vi.fn();
    const result = await handleScanInputStreaming('???', 'popup', {}, onProgress);

    expect(runScanPreparedStreaming).not.toHaveBeenCalled();
    expect(result).toEqual(
      expect.objectContaining({ ok: false, errorKey: 'errorEmptyIoc' }),
    );
    expect(onProgress).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'final', pendingPeers: [] }),
    );
    expect(persistContextScanResult).toHaveBeenCalledWith(result, '???');
  });

  it('honors skipPersist for an invalid streaming IOC', async () => {
    detectIoc.mockReturnValue({ kind: 'unknown', value: '' });
    await handleScanInputStreaming('???', 'content', { skipPersist: true });
    expect(persistContextScanResult).not.toHaveBeenCalled();
  });

  it('serializes a slow old partial write before publishing a newer final result', async () => {
    let releaseWrite!: () => void;
    let writeStarted!: () => void;
    const writing = new Promise<void>(resolve => { writeStarted = resolve; });
    const blockedWrite = new Promise<void>(resolve => { releaseWrite = resolve; });
    persistContextScanResult.mockImplementationOnce(async () => {
      writeStarted();
      await blockedWrite;
    });
    runScanPreparedStreaming.mockImplementationOnce(async (_prepared, _opts, onProgress) => {
      await onProgress({ result: { ...okResult, pendingPeers: ['usom'] }, phase: 'partial', pendingPeers: ['usom'] });
      return okResult;
    }).mockResolvedValueOnce({ ...okResult, ioc: '8.8.8.8' });
    const older = handleScanInputStreaming('1.1.1.1', 'content');
    await writing;
    const newer = handleScanInputStreaming('8.8.8.8', 'popup');
    await Promise.resolve();
    expect(persistContextScanResult).toHaveBeenCalledTimes(1);
    releaseWrite();
    await Promise.all([older, newer]);
    expect(persistContextScanResult).toHaveBeenCalledTimes(2);
    expect(persistContextScanResult).toHaveBeenLastCalledWith(expect.objectContaining({ ioc: '8.8.8.8' }), '8.8.8.8');
  });

  it('does not let cancellation of a superseded scan replace the newer result', async () => {
    const controller = new AbortController();
    let abortOld!: () => void;
    let oldStarted!: () => void;
    const started = new Promise<void>(resolve => { oldStarted = resolve; });
    const waiting = new Promise<void>(resolve => { abortOld = resolve; });
    runScanPreparedStreaming.mockImplementationOnce(async (_prepared, _opts, onProgress) => {
      await onProgress({ result: { ...okResult, pendingPeers: ['usom'] }, phase: 'partial', pendingPeers: ['usom'] });
      oldStarted();
      await waiting;
      controller.abort();
      throw controller.signal.reason;
    }).mockResolvedValueOnce({ ...okResult, ioc: '8.8.8.8' });
    const older = handleScanInputStreaming('1.1.1.1', 'content', { signal: controller.signal });
    const rejected = expect(older).rejects.toMatchObject({ name: 'AbortError' });
    await started;
    await handleScanInputStreaming('8.8.8.8', 'popup');
    const writes = persistContextScanResult.mock.calls.length;
    abortOld();
    await rejected;
    expect(persistContextScanResult).toHaveBeenCalledTimes(writes);
    expect(persistContextScanResult).toHaveBeenLastCalledWith(expect.objectContaining({ ioc: '8.8.8.8' }), '8.8.8.8');
  });

  it('persists an unexpected context-menu failure through the shared result bridge', async () => {
    runScanPreparedStreaming.mockRejectedValueOnce(new Error('Storage unavailable'));
    await expect(handleScanInputStreaming('1.1.1.1', 'context')).rejects.toThrow('Storage unavailable');
    expect(persistContextScanResult).toHaveBeenCalledWith(expect.objectContaining({ ok: false, ioc: '1.1.1.1' }), '1.1.1.1');
    expect(notifyContextMenuScanOutcome).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
    expect(clearScanSessionIntent).toHaveBeenCalled();
  });

  it('does not publish an older context-menu failure over a newer scan', async () => {
    let failOld!: (error: Error) => void;
    runScanPreparedStreaming.mockImplementationOnce(() => new Promise((_resolve, reject) => { failOld = reject; }))
      .mockResolvedValueOnce({ ...okResult, ioc: '8.8.8.8' });
    const oldRun = handleScanInputStreaming('1.1.1.1', 'context');
    const rejected = expect(oldRun).rejects.toThrow('old scan failed');
    await handleScanInputStreaming('8.8.8.8', 'popup');
    const writes = persistContextScanResult.mock.calls.length;
    failOld(new Error('old scan failed'));
    await rejected;
    expect(persistContextScanResult).toHaveBeenCalledTimes(writes);
    expect(persistContextScanResult).toHaveBeenLastCalledWith(expect.objectContaining({ ioc: '8.8.8.8' }), '8.8.8.8');
  });
});

describe('persistPartialScanResult', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    persistContextScanResult.mockResolvedValue(undefined);
  });

  it('writes context sticky for every single scan, never for batch', async () => {
    await persistPartialScanResult(okResult, 'popup');
    expect(persistContextScanResult).toHaveBeenCalledWith(okResult, '1.1.1.1');

    persistContextScanResult.mockClear();
    await persistPartialScanResult(okResult, 'context');
    expect(persistContextScanResult).toHaveBeenCalledWith(okResult, '1.1.1.1');

    persistContextScanResult.mockClear();
    await persistPartialScanResult(okResult, 'batch');
    expect(persistContextScanResult).not.toHaveBeenCalled();
  });

  it('no-ops when signal is aborted', async () => {
    const ac = new AbortController();
    ac.abort();
    await persistPartialScanResult(okResult, 'content', { signal: ac.signal });
    expect(persistContextScanResult).not.toHaveBeenCalled();
  });
});

describe('persistFinalScanResult', () => {
  it('does not publish a final result after cancellation during the history write', async () => {
    const controller = new AbortController();
    persistSingleScanSuccess.mockImplementationOnce(async () => { controller.abort(); });
    await persistFinalScanResult(okResult, 'popup', { signal: controller.signal });
    expect(persistContextScanResult).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    persistContextScanResult.mockResolvedValue(undefined);
    persistSingleScanSuccess.mockResolvedValue(undefined);
  });

  it('writes context sticky on !ok final so pending peer state is cleared', async () => {
    const fail = {
      ok: false as const,
      ioc: '1.1.1.1',
      errorKey: 'errorScanFailed',
      error: 'failed',
      asyncPeersPending: true,
      pendingPeers: ['usom'],
    };
    await persistFinalScanResult(fail, 'popup');
    expect(persistContextScanResult).toHaveBeenCalledWith(fail, '1.1.1.1');
    expect(persistSingleScanSuccess).not.toHaveBeenCalled();
  });

  it('does not write context sticky for batch !ok finals', async () => {
    await persistFinalScanResult(
      { ok: false, ioc: '1.1.1.1', errorKey: 'errorScanFailed', error: 'failed' },
      'batch',
    );
    expect(persistContextScanResult).not.toHaveBeenCalled();
  });

  it('notifies a failed context-menu scan as well as persisting its terminal result', async () => {
    const failure = { ok: false as const, ioc: 'example.com', errorKey: 'errorScanFailed' };
    await persistFinalScanResult(failure, 'context');
    expect(persistContextScanResult).toHaveBeenCalledWith(failure, 'example.com');
    expect(notifyContextMenuScanOutcome).toHaveBeenCalledWith(failure);
  });
});

describe('publishRecentResult', () => {
  const row = { ioc: '1.1.1.1', kind: 'ip', ts: 123, threatLevel: 'malicious' };
  beforeEach(() => { vi.clearAllMocks(); });

  it('puts the saved result of the asked indicator into the shared slot', async () => {
    storageGet.mockResolvedValue({
      vtRecentHistory: [{ ioc: '8.8.8.8', kind: 'ip', ts: 456 }, row],
      vtContextScanResult: { payload: { ok: true, ioc: '8.8.8.8', iocKind: 'ip' } },
    });
    await publishRecentResult('ip', '1.1.1.1');
    expect(persistContextScanResult).toHaveBeenCalledWith(
      { ok: true, ioc: '1.1.1.1', iocKind: 'ip', savedAt: 123, threatLevel: 'malicious' }, '1.1.1.1',
    );
  });

  it('leaves the slot alone without a saved result', async () => {
    storageGet.mockResolvedValue({ vtRecentHistory: [] });
    await publishRecentResult('ip', '1.1.1.1');
    expect(persistContextScanResult).not.toHaveBeenCalled();
  });
});
