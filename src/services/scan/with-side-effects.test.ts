// handleScanInputStreaming — abort, synthetic final, skipPersist, partial persist errors.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const persistSingleScanSuccess = vi.fn();
const recordScanStat = vi.fn();
const persistContextScanResult = vi.fn();
const notifyContextMenuScanOutcome = vi.fn();
const runScanPrepared = vi.fn();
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
  runScanPrepared: (...args: unknown[]) => runScanPrepared(...args),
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

import {
  handleScanInputStreaming,
  persistFinalScanResult,
  persistPartialScanResult,
} from '@/services/scan/with-side-effects';

const okResult = {
  ok: true as const,
  ioc: '1.1.1.1',
  iocKind: 'ip' as const,
  threatLevel: 'clean' as const,
};

describe('handleScanInputStreaming', () => {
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
  });
});

describe('persistPartialScanResult', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    persistContextScanResult.mockResolvedValue(undefined);
  });

  it('writes context sticky for popup/content only', async () => {
    await persistPartialScanResult(okResult, 'popup');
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
});
