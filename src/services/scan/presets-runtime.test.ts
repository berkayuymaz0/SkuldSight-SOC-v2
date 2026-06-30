// presets-runtime — Heimdall backfill yardımcıları.

import { describe, expect, it } from 'vitest';

import type { ScanPayload } from '@/services/integrations/vt';

import { backfillCustomVerdictOnPayload } from './presets-runtime';

describe('backfillCustomVerdictOnPayload', () => {
  it('adds customVerdict when missing on ok payload', () => {
    const payload: ScanPayload = {
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      stats: {
        malicious: 1,
        suspicious: 0,
        undetected: 70,
        harmless: 0,
        timeout: 0,
        failure: 0,
        confirmedTimeout: 0,
        typeUnsupported: 0,
      },
      threatLevel: 'malicious',
    };
    backfillCustomVerdictOnPayload(payload);
    expect(payload.customVerdict).toEqual(
      expect.objectContaining({ score: expect.any(Number), level: expect.any(String) }),
    );
  });

  it('does not overwrite existing customVerdict', () => {
    const existing = { score: 42, level: 'malicious' as const, reasons: ['test'] };
    const payload: ScanPayload = {
      ok: true,
      ioc: 'example.com',
      iocKind: 'domain',
      customVerdict: existing,
    };
    backfillCustomVerdictOnPayload(payload);
    expect(payload.customVerdict).toBe(existing);
  });

  it('ignores failed payloads', () => {
    const payload: ScanPayload = { ok: false, error: 'fail' };
    backfillCustomVerdictOnPayload(payload);
    expect(payload.customVerdict).toBeUndefined();
  });
});
