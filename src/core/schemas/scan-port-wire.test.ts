import { describe, expect, it } from 'vitest';

import {
  batchLineMessageSchema,
  safeParseBatchPortMessage,
  safeParseScanResultMessage,
} from './scan-port-wire';

describe('safeParseBatchPortMessage', () => {
  it('accepts BATCH_LINE / DONE / ERROR', () => {
    expect(
      safeParseBatchPortMessage({ type: 'BATCH_LINE', index: 0, ok: true, ioc: '1.2.3.4' }).success,
    ).toBe(true);
    expect(safeParseBatchPortMessage({ type: 'BATCH_DONE' }).success).toBe(true);
    expect(
      safeParseBatchPortMessage({ type: 'BATCH_ERROR', error: 'boom', errorKey: 'errorBatchFailed' })
        .success,
    ).toBe(true);
  });

  it('rejects NaN index, unknown type, empty object', () => {
    expect(safeParseBatchPortMessage({ type: 'BATCH_LINE', index: Number.NaN }).success).toBe(
      false,
    );
    expect(safeParseBatchPortMessage({ type: 'SCAN_RESULT' }).success).toBe(false);
    expect(safeParseBatchPortMessage({}).success).toBe(false);
  });

  it('rejects non-integer or negative BATCH_LINE index', () => {
    expect(batchLineMessageSchema.safeParse({ type: 'BATCH_LINE', index: -1 }).success).toBe(false);
    expect(batchLineMessageSchema.safeParse({ type: 'BATCH_LINE', index: 1.5 }).success).toBe(
      false,
    );
    expect(batchLineMessageSchema.safeParse({ type: 'BATCH_LINE', index: 0 }).success).toBe(true);
  });

  it('prefers LINE over DONE when type is LINE', () => {
    const parsed = safeParseBatchPortMessage({ type: 'BATCH_LINE', index: 2, ok: false });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.type).toBe('BATCH_LINE');
    }
  });
});

describe('SCAN_RESULT pendingPeers refine', () => {
  it('accepts non-empty peer id tokens', () => {
    const parsed = safeParseScanResultMessage({
      type: 'SCAN_RESULT',
      phase: 'partial',
      result: { ok: true, pendingPeers: ['usom', 'abuse'] },
      pendingPeers: ['usom'],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects empty or oversized pendingPeers entries', () => {
    expect(
      safeParseScanResultMessage({
        type: 'SCAN_RESULT',
        pendingPeers: [''],
      }).success,
    ).toBe(false);
    expect(
      safeParseScanResultMessage({
        type: 'SCAN_RESULT',
        result: { pendingPeers: ['x'.repeat(65)] },
      }).success,
    ).toBe(false);
  });
});
