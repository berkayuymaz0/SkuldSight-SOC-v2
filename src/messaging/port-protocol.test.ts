// PortProtocolMap Zod şekilleri ve batch skip çözümlemesi.

import { describe, expect, it } from 'vitest';

import {
  MAX_BATCH_LINE_LEN,
  MAX_BATCH_LINES,
  MAX_SCAN_PAYLOAD_LEN,
  batchDoneMessageSchema,
  batchErrorMessageSchema,
  batchLineMessageSchema,
  resolveBatchSkipIntegrationIds,
  safeParseScanBatchRequest,
  safeParseScanResultMessage,
  safeParseScanSingleRequest,
  scanPortPhaseSchema,
} from '@/messaging/port-protocol';
import {
  isValidBatchScanMessage,
  isValidSingleScanMessage,
} from '@/messaging/sender-guards';

describe('port-protocol', () => {
  describe('SCAN_SINGLE', () => {
    it('accepts a minimal valid request', () => {
      const parsed = safeParseScanSingleRequest({
        type: 'SCAN_SINGLE',
        payload: '8.8.8.8',
        stripNoise: true,
        source: 'popup',
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.payload).toBe('8.8.8.8');
        expect(parsed.data.source).toBe('popup');
      }
      expect(isValidSingleScanMessage({ type: 'SCAN_SINGLE', payload: 'x' })).toBe(true);
    });

    it('rejects oversized payload', () => {
      const payload = 'a'.repeat(MAX_SCAN_PAYLOAD_LEN + 1);
      expect(safeParseScanSingleRequest({ type: 'SCAN_SINGLE', payload }).success).toBe(false);
      expect(isValidSingleScanMessage({ type: 'SCAN_SINGLE', payload })).toBe(false);
    });

    it('rejects wrong type', () => {
      expect(isValidSingleScanMessage({ type: 'SCAN_BATCH', lines: [] })).toBe(false);
    });
  });

  describe('SCAN_BATCH', () => {
    it('accepts batchUseAbuse preference', () => {
      const parsed = safeParseScanBatchRequest({
        type: 'SCAN_BATCH',
        lines: ['1.1.1.1', 'evil.com'],
        batchUseAbuse: false,
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.batchUseAbuse).toBe(false);
        expect(parsed.data.lines).toEqual(['1.1.1.1', 'evil.com']);
      }
    });

    it('accepts legacy skipIntegrationIds when catalog ids', () => {
      expect(
        safeParseScanBatchRequest({
          type: 'SCAN_BATCH',
          lines: ['x'],
          skipIntegrationIds: ['abuse'],
        }).success,
      ).toBe(true);
    });

    it('rejects unknown skipIntegrationIds', () => {
      expect(
        safeParseScanBatchRequest({
          type: 'SCAN_BATCH',
          lines: ['x'],
          skipIntegrationIds: ['not-a-peer'],
        }).success,
      ).toBe(false);
      expect(
        isValidBatchScanMessage({
          type: 'SCAN_BATCH',
          lines: ['x'],
          skipIntegrationIds: ['not-a-peer'],
        }),
      ).toBe(false);
    });

    it('rejects too many lines or oversized line', () => {
      expect(
        safeParseScanBatchRequest({
          type: 'SCAN_BATCH',
          lines: Array.from({ length: MAX_BATCH_LINES + 1 }, () => 'a'),
        }).success,
      ).toBe(false);
      expect(
        safeParseScanBatchRequest({
          type: 'SCAN_BATCH',
          lines: ['b'.repeat(MAX_BATCH_LINE_LEN + 1)],
        }).success,
      ).toBe(false);
    });

    it('rejects empty lines array', () => {
      expect(
        safeParseScanBatchRequest({
          type: 'SCAN_BATCH',
          lines: [],
        }).success,
      ).toBe(false);
      expect(isValidBatchScanMessage({ type: 'SCAN_BATCH', lines: [] })).toBe(false);
    });
  });

  describe('SCAN_RESULT phase', () => {
    it('transforms legacy sync to partial', () => {
      expect(scanPortPhaseSchema.parse('sync')).toBe('partial');
      expect(scanPortPhaseSchema.parse('partial')).toBe('partial');
      expect(scanPortPhaseSchema.parse('final')).toBe('final');
    });

    it('parses SCAN_RESULT envelope with default final phase', () => {
      const parsed = safeParseScanResultMessage({
        type: 'SCAN_RESULT',
        result: { ok: true, ioc: 'x' },
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.phase).toBe('final');
      }
    });

    it('parses SCAN_RESULT with sync phase as partial', () => {
      const parsed = safeParseScanResultMessage({
        type: 'SCAN_RESULT',
        phase: 'sync',
        result: { ok: true },
        pendingPeers: ['usom'],
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.phase).toBe('partial');
        expect(parsed.data.pendingPeers).toEqual(['usom']);
      }
    });
  });

  describe('BATCH_* responses', () => {
    it('validates BATCH_LINE / BATCH_DONE / BATCH_ERROR shapes', () => {
      expect(
        batchLineMessageSchema.safeParse({
          type: 'BATCH_LINE',
          index: 0,
          result: { ok: true },
        }).success,
      ).toBe(true);
      expect(batchDoneMessageSchema.safeParse({ type: 'BATCH_DONE' }).success).toBe(true);
      expect(
        batchErrorMessageSchema.safeParse({ type: 'BATCH_ERROR', error: 'boom' }).success,
      ).toBe(true);
    });
  });

  describe('resolveBatchSkipIntegrationIds', () => {
    it('prefers batchUseAbuse over legacy skip list', () => {
      expect(resolveBatchSkipIntegrationIds({ batchUseAbuse: true, skipIntegrationIds: ['abuse'] })).toBeUndefined();
      expect(resolveBatchSkipIntegrationIds({ batchUseAbuse: false })).toEqual(['abuse']);
    });

    it('falls back to legacy skipIntegrationIds when preference omitted', () => {
      expect(resolveBatchSkipIntegrationIds({ skipIntegrationIds: ['abuse', 'usom'] })).toEqual([
        'abuse',
        'usom',
      ]);
      expect(resolveBatchSkipIntegrationIds({})).toBeUndefined();
    });
  });
});
