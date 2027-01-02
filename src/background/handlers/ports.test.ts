// registerPortHandlers — fake-port harness ile vt-single / vt-batch akışları.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Runtime } from 'webextension-polyfill';

const EXT_ID = 'test-extension-id';

const handleScanInputStreaming = vi.fn();
const scanErrorResult = vi.fn();
const policyToOptions = vi.fn();
const resolveLiveScanPolicy = vi.fn();
const recordScanStatsMany = vi.fn();
const analyticsEntryFromPayload = vi.fn();
const appendBatchHistoryAndRecent = vi.fn();

vi.mock('@/services/scan', () => ({
  handleScanInputStreaming: (...args: unknown[]) => handleScanInputStreaming(...args),
  scanErrorResult: (...args: unknown[]) => scanErrorResult(...args),
  BatchFast: 'BatchFast',
  policyToOptions: (...args: unknown[]) => policyToOptions(...args),
  resolveLiveScanPolicy: (...args: unknown[]) => resolveLiveScanPolicy(...args),
  toWireScanPayload: (result: Record<string, unknown>) => {
    const { scanResult: _scanResult, ...wire } = result;
    return wire;
  },
}));

vi.mock('@/services/analytics', () => ({
  appendBatchHistoryAndRecent: (...args: unknown[]) => appendBatchHistoryAndRecent(...args),
  recordScanStatsMany: (...args: unknown[]) => recordScanStatsMany(...args),
  analyticsEntryFromPayload: (...args: unknown[]) => analyticsEntryFromPayload(...args),
}));

const { appendScanEvents } = vi.hoisted(() => ({ appendScanEvents: vi.fn(async (_events: Array<{ ioc: string }>) => {}) }));
vi.mock('@/services/scan-events', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  appendScanEvents,
}));

vi.mock('@/shared/log-background-error', () => ({
  logBackgroundError: vi.fn(),
}));

const fetchVtQuotas = vi.fn();
vi.mock('@/services/integrations/vt', () => ({ fetchVtQuotas: () => fetchVtQuotas() }));

import { clearProviderHealthForTests, markProviderDegraded } from '@/services/integrations/provider-health';
import { BATCH_HEARTBEAT_MS } from '@/shared/scan/timeouts';
import {
  CONTENT_SCAN_RATE_LIMIT,
  checkContentScanRateLimit,
  clearContentScanRateLimit,
} from '@/messaging/sender-guards';
import { logBackgroundError } from '@/shared/log-background-error';
import { registerPortHandlers } from './ports';

type FakePort = {
  name: string;
  sender: Runtime.MessageSender | undefined;
  postMessage: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  onMessage: { addListener: (fn: (msg: unknown) => void) => void; _emit: (msg: unknown) => void };
  onDisconnect: { addListener: (fn: () => void) => void; _emit: () => void };
};

function makeFakePort(name: string, sender: Runtime.MessageSender | undefined): FakePort {
  let onMessage: ((msg: unknown) => void) | null = null;
  let onDisconnect: (() => void) | null = null;
  return {
    name,
    sender,
    postMessage: vi.fn(),
    disconnect: vi.fn(),
    onMessage: {
      addListener(fn) {
        onMessage = fn;
      },
      _emit(msg) {
        onMessage?.(msg);
      },
    },
    onDisconnect: {
      addListener(fn) {
        onDisconnect = fn;
      },
      _emit() {
        onDisconnect?.();
      },
    },
  };
}

function sender(partial: Record<string, unknown>): Runtime.MessageSender {
  return { id: EXT_ID, ...partial } as Runtime.MessageSender;
}

const popupSender = sender({ url: `chrome-extension://${EXT_ID}/popup.html` });
const contentSender = (tabId: number) =>
  sender({ tab: { id: tabId, url: 'https://example.com/' } });

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('registerPortHandlers', () => {
  let connectHandler: ((port: FakePort) => void) | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    connectHandler = null;
    vi.stubGlobal('chrome', {
      runtime: {
        id: EXT_ID,
        onConnect: {
          addListener: vi.fn((fn: (port: FakePort) => void) => {
            connectHandler = fn;
          }),
        },
      },
    });

    handleScanInputStreaming.mockImplementation(
      async (
        _input: string,
        _source: string,
        _opts: unknown,
        onProgress?: (progress: {
          result: { ok: boolean; ioc?: string };
          phase: string;
          pendingPeers: unknown[];
        }) => void | Promise<void>,
      ) => {
        const result = { ok: true as const, ioc: '1.1.1.1' };
        if (onProgress) {
          await onProgress({ result, phase: 'final', pendingPeers: [] });
        }
        return result;
      },
    );
    policyToOptions.mockReturnValue({});
    resolveLiveScanPolicy.mockReturnValue('PopupLive');
    scanErrorResult.mockImplementation((err: unknown) => ({
      ok: false,
      error: String(err),
      errorKey: 'errorScanFailed',
    }));
    recordScanStatsMany.mockResolvedValue(undefined);
    analyticsEntryFromPayload.mockImplementation((p: unknown) => p);

    registerPortHandlers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function connect(name: string, portSender: Runtime.MessageSender): FakePort {
    expect(connectHandler).toBeTypeOf('function');
    const port = makeFakePort(name, portSender);
    connectHandler!(port);
    return port;
  }

  describe('connection guards', () => {
    it('disconnects unauthorized senders and unknown port names', () => {
      const wrongId = connect('vt-single', sender({ id: 'other-extension', url: `chrome-extension://other/popup.html` }));
      expect(wrongId.disconnect).toHaveBeenCalledTimes(1);
      expect(wrongId.postMessage).not.toHaveBeenCalled();

      const unknownPort = connect('vt-unknown', popupSender);
      expect(unknownPort.disconnect).toHaveBeenCalledTimes(1);
      expect(unknownPort.postMessage).not.toHaveBeenCalled();
    });
  });

  describe('vt-single', () => {
    it('rejects content spoof from popup sender', () => {
      const port = connect('vt-single', popupSender);
      port.onMessage._emit({
        type: 'SCAN_SINGLE',
        payload: '1.1.1.1',
        source: 'content',
      });

      expect(port.postMessage).toHaveBeenCalledWith({
        type: 'SCAN_RESULT',
        result: {
          ok: false,
          error: 'unauthorized_sender',
          errorKey: 'errorInvalidScanMessage',
        },
        phase: 'final',
      });
      expect(handleScanInputStreaming).not.toHaveBeenCalled();
    });

    it('rejects content scans with invalid tab id', () => {
      const port = connect('vt-single', contentSender(0));
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });

      expect(port.postMessage).toHaveBeenCalledWith({
        type: 'SCAN_RESULT',
        result: {
          ok: false,
          error: 'content_scan_rate_limit',
          errorKey: 'errorContentScanRateLimit',
        },
        phase: 'final',
      });
      expect(handleScanInputStreaming).not.toHaveBeenCalled();
    });

    it('rejects content scans after rate limit is exhausted', () => {
      const tabId = 501;
      for (let i = 0; i < CONTENT_SCAN_RATE_LIMIT; i++) {
        expect(checkContentScanRateLimit(tabId).ok).toBe(true);
      }

      const port = connect('vt-single', contentSender(tabId));
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });

      expect(port.postMessage).toHaveBeenCalledWith({
        type: 'SCAN_RESULT',
        result: {
          ok: false,
          error: 'content_scan_rate_limit',
          errorKey: 'errorContentScanRateLimit',
        },
        phase: 'final',
      });
      expect(handleScanInputStreaming).not.toHaveBeenCalled();

      clearContentScanRateLimit(tabId);
    });

    it('returns invalid_message for malformed SCAN_SINGLE', () => {
      const port = connect('vt-single', popupSender);
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: 'x'.repeat(5000) });

      expect(port.postMessage).toHaveBeenCalledWith({
        type: 'SCAN_RESULT',
        result: {
          ok: false,
          error: 'invalid_message',
          errorKey: 'errorInvalidScanMessage',
        },
        phase: 'final',
      });
      expect(handleScanInputStreaming).not.toHaveBeenCalled();
    });

    it('runs a valid popup scan and posts final SCAN_RESULT', async () => {
      const port = connect('vt-single', popupSender);
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });
      await flushAsync();

      expect(handleScanInputStreaming).toHaveBeenCalledTimes(1);
      expect(port.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'SCAN_RESULT',
          phase: 'final',
          result: expect.objectContaining({ ok: true, ioc: '1.1.1.1' }),
        }),
      );
    });

    it('posts errorNoResponse and disconnects when SCAN_RESULT encode returns null', async () => {
      handleScanInputStreaming.mockImplementation(
        async (
          _input: string,
          _source: string,
          _opts: unknown,
          onProgress?: (progress: {
            result: { ok: boolean; ioc?: string };
            phase: string;
            pendingPeers: unknown[];
          }) => void | Promise<void>,
        ) => {
          const result = { ok: true as const, ioc: '1.1.1.1' };
          // Empty peer id fails Zod → encodeScanResult null → postEncodedOrAbort fallback.
          if (onProgress) {
            await onProgress({ result, phase: 'final', pendingPeers: [''] });
          }
          return result;
        },
      );

      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const port = connect('vt-single', popupSender);
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });
      await flushAsync();
      errSpy.mockRestore();

      expect(logBackgroundError).toHaveBeenCalledWith(
        'ports:encodeFail',
        expect.any(Error),
      );
      expect(port.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'SCAN_RESULT',
          phase: 'final',
          result: expect.objectContaining({ ok: false, errorKey: 'errorNoResponse' }),
        }),
      );
      expect(port.disconnect).toHaveBeenCalled();
    });

    it('strips SW-internal scanResult (byIntegration) from the wire payload', async () => {
      handleScanInputStreaming.mockImplementation(
        async (
          _input: string,
          _source: string,
          _opts: unknown,
          onProgress?: (progress: {
            result: { ok: boolean; ioc?: string; scanResult?: unknown };
            phase: string;
            pendingPeers: unknown[];
          }) => void | Promise<void>,
        ) => {
          const result = {
            ok: true as const,
            ioc: '1.1.1.1',
            scanResult: { ok: true, ioc: '1.1.1.1', iocKind: 'ip', byIntegration: {} },
          };
          if (onProgress) {
            await onProgress({ result, phase: 'final', pendingPeers: [] });
          }
          return result;
        },
      );

      const port = connect('vt-single', popupSender);
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });
      await flushAsync();

      const call = port.postMessage.mock.calls.find(([msg]) => msg.type === 'SCAN_RESULT');
      expect(call?.[0].result).not.toHaveProperty('scanResult');
      expect(call?.[0].result).toEqual(expect.objectContaining({ ok: true, ioc: '1.1.1.1' }));
    });

    it('posts partial SCAN_RESULT with top-level pendingPeers (no scanResult on wire)', async () => {
      handleScanInputStreaming.mockImplementation(
        async (
          _input: string,
          _source: string,
          _opts: unknown,
          onProgress?: (progress: {
            result: { ok: boolean; ioc?: string; scanResult?: unknown; asyncPeersPending?: boolean };
            phase: string;
            pendingPeers: unknown[];
          }) => void | Promise<void>,
        ) => {
          const result = {
            ok: true as const,
            ioc: '1.1.1.1',
            asyncPeersPending: true,
            scanResult: { ok: true, byIntegration: {} },
          };
          if (onProgress) {
            await onProgress({ result, phase: 'partial', pendingPeers: ['usom'] });
            await onProgress({
              result: { ...result, asyncPeersPending: false, scanResult: undefined },
              phase: 'final',
              pendingPeers: [],
            });
          }
          return result;
        },
      );

      const port = connect('vt-single', popupSender);
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });
      await flushAsync();

      const posts = port.postMessage.mock.calls.map(([msg]) => msg).filter((m) => m.type === 'SCAN_RESULT');
      expect(posts.length).toBeGreaterThanOrEqual(2);
      const partial = posts.find((m) => m.phase === 'partial');
      expect(partial).toEqual(
        expect.objectContaining({
          type: 'SCAN_RESULT',
          phase: 'partial',
          pendingPeers: ['usom'],
          result: expect.objectContaining({ ok: true, ioc: '1.1.1.1', asyncPeersPending: true }),
        }),
      );
      expect(partial?.result).not.toHaveProperty('scanResult');
    });

    it('aborts the previous scan when a second SCAN_SINGLE arrives', async () => {
      const signals: AbortSignal[] = [];
      handleScanInputStreaming.mockImplementation(
        async (_input, _source, opts: { signal?: AbortSignal }, onProgress) => {
          if (opts?.signal) {
            signals.push(opts.signal);
          }
          return new Promise((resolve) => {
            opts?.signal?.addEventListener('abort', () => {
              resolve({ ok: false, error: 'aborted', errorKey: 'errorScanFailed' });
            });
            // First call hangs until aborted; second may complete via onProgress
            void onProgress;
          });
        },
      );

      const port = connect('vt-single', popupSender);
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });
      await flushAsync();
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '8.8.8.8' });
      await flushAsync();

      expect(handleScanInputStreaming).toHaveBeenCalledTimes(2);
      expect(signals[0]?.aborted).toBe(true);
    });

    it('does not post scan results after disconnect', async () => {
      let progressCallback:
        | ((progress: {
            result: { ok: boolean; ioc?: string };
            phase: string;
            pendingPeers: unknown[];
          }) => void | Promise<void>)
        | undefined;

      handleScanInputStreaming.mockImplementation(
        async (_input, _source, _opts, onProgress) => {
          progressCallback = onProgress;
          return new Promise(() => {
            /* never resolves until test drives callback */
          });
        },
      );

      const port = connect('vt-single', popupSender);
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });
      await flushAsync();

      port.postMessage.mockClear();
      port.onDisconnect._emit();

      await progressCallback?.({
        result: { ok: true, ioc: '1.1.1.1' },
        phase: 'final',
        pendingPeers: [],
      });
      await flushAsync();

      expect(port.postMessage).not.toHaveBeenCalled();
    });

    it('aborts in-flight scan when safePortPost fails (dead receiver)', async () => {
      let capturedSignal: AbortSignal | undefined;
      let progressCallback:
        | ((progress: {
            result: { ok: boolean; ioc?: string };
            phase: string;
            pendingPeers: unknown[];
          }) => void | Promise<void>)
        | undefined;

      handleScanInputStreaming.mockImplementation(
        async (_input, _source, opts: { signal?: AbortSignal }, onProgress) => {
          capturedSignal = opts?.signal;
          progressCallback = onProgress;
          return new Promise(() => {
            /* hang until aborted */
          });
        },
      );

      const port = connect('vt-single', popupSender);
      port.onMessage._emit({ type: 'SCAN_SINGLE', payload: '1.1.1.1' });
      await flushAsync();

      port.postMessage.mockImplementation(() => {
        throw new Error('port disconnected');
      });

      await progressCallback?.({
        result: { ok: true, ioc: '1.1.1.1' },
        phase: 'partial',
        pendingPeers: ['abuseipdb'],
      });
      await flushAsync();

      expect(capturedSignal?.aborted).toBe(true);
    });
  });

  describe('vt-batch', () => {
    it('stops posting BATCH_LINE after disconnect mid-batch', async () => {
      let releaseFirst: (() => void) | undefined;
      handleScanInputStreaming.mockImplementation(async (_input, _source, opts: { signal?: AbortSignal }) => {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
          opts?.signal?.addEventListener('abort', () => resolve());
        });
        return { ok: true as const, ioc: '1.1.1.1' };
      });

      const port = connect('vt-batch', popupSender);
      port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1', '8.8.8.8'] });
      await flushAsync();

      port.onDisconnect._emit();
      releaseFirst?.();
      await flushAsync();

      const batchLines = port.postMessage.mock.calls
        .map(([msg]) => msg)
        .filter((msg) => msg.type === 'BATCH_LINE');
      expect(batchLines.length).toBeLessThan(2);
    });

    it('saves the finished lines when the popup goes away mid-batch', async () => {
      appendBatchHistoryAndRecent.mockClear();
      handleScanInputStreaming.mockImplementation(async (ioc: string, _s, opts: { signal?: AbortSignal }) => {
        if (ioc === '9.9.9.9') {
          await new Promise<void>((resolve) => opts.signal?.addEventListener('abort', () => resolve()));
        }
        return { ok: true as const, ioc, iocKind: 'ip', threatLevel: 'malicious' };
      });
      const port = connect('vt-batch', popupSender);
      port.onMessage._emit({
        type: 'SCAN_BATCH', lines: ['1.1.1.1', '9.9.9.9', '8.8.8.8'], batchId: 'batch-x', fileName: 'iocs.txt',
      });
      await flushAsync();
      expect(appendBatchHistoryAndRecent).not.toHaveBeenCalled();
      port.onDisconnect._emit();
      await flushAsync();
      await vi.waitFor(() => expect(appendBatchHistoryAndRecent).toHaveBeenCalledTimes(1));
      const saved = appendBatchHistoryAndRecent.mock.calls[0]![0];
      expect(saved).toMatchObject({
        id: 'batch-x', fileName: 'iocs.txt', total: 1, planned: 3, counts: { malicious: 1 },
      });
      expect(saved.csv.split('\r\n')).toHaveLength(2);
    });

    it('leaves a run that completed to the popup', async () => {
      appendBatchHistoryAndRecent.mockClear();
      const port = connect('vt-batch', popupSender);
      port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1', '8.8.8.8'], batchId: 'batch-y' });
      await flushAsync();
      port.onDisconnect._emit();
      await flushAsync();
      expect(appendBatchHistoryAndRecent).not.toHaveBeenCalled();
    });

    it('logs batch events newest first', async () => {
      handleScanInputStreaming.mockImplementation(async (ioc: string) => ({ ok: true as const, ioc, iocKind: 'ip' }));
      appendScanEvents.mockClear();
      const port = connect('vt-batch', popupSender);
      port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1', '8.8.8.8'] });
      await flushAsync();
      expect(appendScanEvents.mock.calls[0]?.[0].map((e) => e.ioc)).toEqual(['8.8.8.8', '1.1.1.1']);
    });

    it('deduplicates identical lines within one batch', async () => {
      const port = connect('vt-batch', popupSender);
      port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1', '1.1.1.1'] });
      await flushAsync();

      expect(handleScanInputStreaming).toHaveBeenCalledTimes(1);
      expect(handleScanInputStreaming).toHaveBeenCalledWith(
        '1.1.1.1',
        'batch',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
        undefined,
      );

      const batchLines = port.postMessage.mock.calls
        .map(([msg]) => msg)
        .filter((msg) => msg.type === 'BATCH_LINE');
      expect(batchLines).toHaveLength(2);
      expect(batchLines[0]).toEqual(
        expect.objectContaining({
          index: 0,
          total: 2,
          line: '1.1.1.1',
          result: expect.objectContaining({ ok: true, ioc: '1.1.1.1' }),
        }),
      );
      expect(batchLines[1]).toEqual(
        expect.objectContaining({
          index: 1,
          total: 2,
          line: '1.1.1.1',
          result: expect.objectContaining({ ok: true, ioc: '1.1.1.1' }),
        }),
      );
      expect(port.postMessage).toHaveBeenCalledWith({ type: 'BATCH_DONE' });
      expect(recordScanStatsMany).toHaveBeenCalledTimes(1);
    });

    it('strips SW-internal scanResult from BATCH_LINE payloads', async () => {
      handleScanInputStreaming.mockImplementation(async () => ({
        ok: true as const,
        ioc: '1.1.1.1',
        scanResult: { ok: true, ioc: '1.1.1.1', iocKind: 'ip', byIntegration: {} },
      }));

      const port = connect('vt-batch', popupSender);
      port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1'] });
      await flushAsync();

      const batchLine = port.postMessage.mock.calls
        .map(([msg]) => msg)
        .find((msg) => msg.type === 'BATCH_LINE');
      expect(batchLine?.result).not.toHaveProperty('scanResult');
      expect(batchLine).toEqual(
        expect.objectContaining({
          result: expect.objectContaining({ ok: true, ioc: '1.1.1.1' }),
        }),
      );
    });

    describe('VirusTotal request limit', () => {
      const vt = (status: string, errorKey?: string) => ({
        ok: true as const, ioc: '1.1.1.1', iocKind: 'ip',
        presentation: { cards: [{ id: 'vt', status, ...(errorKey ? { errorKey } : {}) }] },
      });
      const sent = (port: FakePort, type: string) =>
        port.postMessage.mock.calls.map(([msg]) => msg).filter((msg) => msg.type === type);
      beforeEach(() => {
        vi.useFakeTimers();
        handleScanInputStreaming.mockReset();
        fetchVtQuotas.mockReset();
        fetchVtQuotas.mockResolvedValue({ ok: true, daily: { used: 10, allowed: 500, remaining: 490 } });
      });
      afterEach(() => {
        clearProviderHealthForTests();
        vi.useRealTimers();
      });

      it('waits the limit out and asks the same line again', async () => {
        handleScanInputStreaming
          .mockImplementationOnce(async () => {
            markProviderDegraded('vt', 'http-429', 30_000);
            return vt('error', 'errorVtRateLimit');
          })
          .mockResolvedValue(vt('ok'));
        const port = connect('vt-batch', popupSender);
        port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1'] });
        await vi.advanceTimersByTimeAsync(1_000);
        expect(sent(port, 'BATCH_LINE')).toEqual([]);
        expect(sent(port, 'BATCH_WAIT')[0]!.resumeAt).toBeGreaterThan(Date.now());
        await vi.advanceTimersByTimeAsync(30_000);
        expect(handleScanInputStreaming).toHaveBeenCalledTimes(2);
        expect(sent(port, 'BATCH_LINE')).toHaveLength(1);
        expect(sent(port, 'BATCH_LINE')[0]!.result.presentation.cards[0].status).toBe('ok');
        expect(port.postMessage).toHaveBeenLastCalledWith({ type: 'BATCH_DONE' });
      });

      it('stops instead of spending the list once the quota is used up', async () => {
        fetchVtQuotas.mockResolvedValue({ ok: true, daily: { used: 500, allowed: 500, remaining: 0 } });
        handleScanInputStreaming.mockResolvedValueOnce(vt('ok')).mockResolvedValue(vt('error', 'errorVtRateLimit'));
        const port = connect('vt-batch', popupSender);
        port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1', '8.8.8.8', '9.9.9.9'] });
        await vi.advanceTimersByTimeAsync(1_000);
        expect(handleScanInputStreaming).toHaveBeenCalledTimes(2);
        expect(sent(port, 'BATCH_LINE')).toHaveLength(1);
        expect(port.postMessage).toHaveBeenLastCalledWith({ type: 'BATCH_DONE', stopped: 'vtQuota' });
      });

      it('leaves a wait at once when the popup goes away', async () => {
        handleScanInputStreaming.mockResolvedValue(vt('error', 'errorVtRateLimit'));
        const port = connect('vt-batch', popupSender);
        port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1', '8.8.8.8'] });
        await vi.advanceTimersByTimeAsync(1_000);
        port.onDisconnect._emit();
        const posts = port.postMessage.mock.calls.length;
        await vi.advanceTimersByTimeAsync(120_000);
        expect(handleScanInputStreaming).toHaveBeenCalledTimes(1);
        expect(port.postMessage).toHaveBeenCalledTimes(posts);
      });

      it('says that it is alive while one line takes long', async () => {
        handleScanInputStreaming.mockImplementation(
          () => new Promise((resolve) => setTimeout(() => resolve(vt('ok')), BATCH_HEARTBEAT_MS * 2.5)),
        );
        const port = connect('vt-batch', popupSender);
        port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['1.1.1.1'] });
        await vi.advanceTimersByTimeAsync(BATCH_HEARTBEAT_MS * 10);
        expect(sent(port, 'BATCH_WAIT')).toEqual([{ type: 'BATCH_WAIT' }, { type: 'BATCH_WAIT' }]);
      });
    });

    it('marks empty and whitespace lines without scanning', async () => {
      const port = connect('vt-batch', popupSender);
      port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['', '   ', '1.1.1.1'] });
      await flushAsync();

      expect(handleScanInputStreaming).toHaveBeenCalledTimes(1);

      const batchLines = port.postMessage.mock.calls
        .map(([msg]) => msg)
        .filter((msg) => msg.type === 'BATCH_LINE');
      expect(batchLines[0]).toEqual(
        expect.objectContaining({ index: 0, total: 3, status: 'empty', raw: '' }),
      );
      expect(batchLines[1]).toEqual(
        expect.objectContaining({ index: 1, total: 3, status: 'empty', raw: '   ' }),
      );
      expect(batchLines[2]).toEqual(
        expect.objectContaining({
          index: 2,
          total: 3,
          line: '1.1.1.1',
          result: expect.objectContaining({ ok: true }),
        }),
      );
    });

    it('returns invalid_message for malformed SCAN_BATCH', () => {
      const port = connect('vt-batch', popupSender);
      port.onMessage._emit({ type: 'SCAN_BATCH', lines: ['ok', 'x'.repeat(5000)] });

      expect(port.postMessage).toHaveBeenCalledWith({
        type: 'BATCH_ERROR',
        error: 'invalid_message',
        errorKey: 'errorInvalidScanMessage',
      });
      expect(handleScanInputStreaming).not.toHaveBeenCalled();
    });

    it('rejects batch connections from content senders', () => {
      const port = connect('vt-batch', contentSender(5));
      expect(port.disconnect).toHaveBeenCalledTimes(1);
      expect(port.postMessage).not.toHaveBeenCalled();
    });
  });
});
