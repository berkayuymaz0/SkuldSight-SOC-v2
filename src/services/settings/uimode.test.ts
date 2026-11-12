import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { localStorage } from '@/services/storage';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import type { ScanPayload } from '@/shared/scan/legacy-payload';
import { persistContextScanResult, CONTEXT_SCAN_RESULT_KEY } from './uimode';

describe('context scan storage', () => {
  beforeEach(() => fakeBrowser.reset());

  it('preserves peer errors and pending peers when the first completed provider fails', async () => {
    await persistContextScanResult({
      ok: false, ioc: 'example.com', iocKind: 'domain', errorKey: 'errorPeerTimeout',
      presentation: { ok: false, ioc: 'example.com', iocKind: 'domain', cards: [
        { id: 'vt', status: 'error', detail: null, errorKey: 'errorPeerTimeout' },
        { id: 'usom', status: 'pending', detail: null },
      ] },
    });
    const row = await localStorage.getItem(CONTEXT_SCAN_RESULT_KEY);
    expect(row?.payload.ioc).toBe('example.com');
    expect(hasAnyPendingPeer(row?.payload as ScanPayload)).toBe(true);
    expect(row?.payload.presentation).toMatchObject({ cards: [
      { id: 'vt', status: 'error', errorKey: 'errorPeerTimeout' },
      { id: 'usom', status: 'pending' },
    ] });
  });

  it('does not store the internal canonical scanResult alongside presentation', async () => {
    const payload = {
      ok: true as const, ioc: 'example.com', iocKind: 'domain' as const,
      scanResult: { byIntegration: { vt: { rawHeavyData: 'internal-only' } } },
      presentation: { ok: true, ioc: 'example.com', iocKind: 'domain', cards: [
        { id: 'vt', status: 'ok', detail: { stats: { malicious: 1 } } },
      ] },
    };
    await persistContextScanResult(payload);
    const row = await localStorage.getItem(CONTEXT_SCAN_RESULT_KEY);
    expect(row?.payload).not.toHaveProperty('scanResult');
    expect(row?.payload.presentation).toBeTruthy();
    expect(payload.scanResult).toBeTruthy();
  });
});
