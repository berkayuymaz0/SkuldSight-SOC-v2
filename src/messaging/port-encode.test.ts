import { describe, expect, it, vi } from 'vitest';

import {
  encodeBatchDone,
  encodeBatchError,
  encodeBatchLine,
  encodeScanResult,
} from './port-encode';

describe('port-encode', () => {
  it('encodes SCAN_RESULT with phase default', () => {
    const msg = encodeScanResult({
      result: { ok: true, ioc: '1.2.3.4' },
      pendingPeers: [],
    });
    expect(msg).toEqual(
      expect.objectContaining({
        type: 'SCAN_RESULT',
        phase: 'final',
        result: expect.objectContaining({ ok: true, ioc: '1.2.3.4' }),
        pendingPeers: [],
      }),
    );
  });

  it('encodes BATCH_LINE with nested result', () => {
    const msg = encodeBatchLine({
      index: 1,
      total: 3,
      line: 'evil.com',
      result: { ok: false, errorKey: 'errorScanFailed' },
    });
    expect(msg).toEqual(
      expect.objectContaining({
        type: 'BATCH_LINE',
        index: 1,
        total: 3,
        line: 'evil.com',
        result: expect.objectContaining({ ok: false, errorKey: 'errorScanFailed' }),
      }),
    );
    expect(msg).not.toHaveProperty('ok');
  });

  it('encodes empty BATCH_LINE without result', () => {
    expect(
      encodeBatchLine({ index: 0, total: 1, status: 'empty', raw: '   ' }),
    ).toEqual(
      expect.objectContaining({
        type: 'BATCH_LINE',
        status: 'empty',
        raw: '   ',
      }),
    );
  });

  it('encodes BATCH_DONE / BATCH_ERROR', () => {
    expect(encodeBatchDone()).toEqual({ type: 'BATCH_DONE' });
    expect(encodeBatchError({ error: 'boom', errorKey: 'errorBatchFailed' })).toEqual({
      type: 'BATCH_ERROR',
      error: 'boom',
      errorKey: 'errorBatchFailed',
    });
  });

  it('returns null and logs on invalid SCAN_RESULT', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(encodeScanResult({ pendingPeers: [''] })).toBeNull();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('returns null and logs on invalid BATCH_LINE index', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(encodeBatchLine({ index: -1 })).toBeNull();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
