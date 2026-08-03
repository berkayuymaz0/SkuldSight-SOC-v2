import { beforeEach, describe, expect, it, vi } from 'vitest';

const enqueueMock = vi.fn(async (fn: () => Promise<void>) => fn());
const getItemMock = vi.fn();
const setItemMock = vi.fn();

vi.mock('@/services/analytics', () => ({
  enqueueLocalDataWrite: (fn: () => Promise<void>) => enqueueMock(fn),
}));

vi.mock('@/services/storage', () => ({
  localStorage: {
    getItem: (...args: unknown[]) => getItemMock(...args),
    setItem: (...args: unknown[]) => setItemMock(...args),
  },
}));

import {
  appendScanEvent,
  appendScanEvents,
  buildScanEventFromPayload,
} from '@/services/scan-events';
import type { ScanEvent } from '@/shared/scan-events';

describe('services/scan-events', () => {
  beforeEach(() => {
    enqueueMock.mockClear();
    getItemMock.mockReset();
    setItemMock.mockReset();
    getItemMock.mockResolvedValue([]);
    setItemMock.mockResolvedValue(undefined);
  });

  it('builds ok/error events and rejects missing kind', () => {
    const ok = buildScanEventFromPayload(
      {
        ok: true,
        ioc: '1.2.3.4',
        iocKind: 'ip',
        threatLevel: 'malicious',
        presentation: {
          ioc: '1.2.3.4',
          iocKind: 'ip',
          ok: true,
          cards: [{ id: 'vt', status: 'ok', detail: {}, signals: { score: 2 } }],
        },
      },
      { source: 'popup', startedAt: 1000, now: 1500 },
    );
    expect(ok?.verdict).toBe('malicious');
    expect(ok?.durationMs).toBe(500);
    expect(ok?.peers[0]).toMatchObject({ id: 'vt', status: 'ok', score: 2 });

    const err = buildScanEventFromPayload(
      {
        ok: false,
        ioc: 'evil.com',
        iocKind: 'domain',
        errorKey: 'errorScanFailed',
      },
      { source: 'content', now: 2000 },
    );
    expect(err?.verdict).toBe('error');
    expect(err?.errorKey).toBe('errorScanFailed');

    expect(
      buildScanEventFromPayload(
        { ok: true, ioc: 'x', iocKind: 'hash' as 'ip' },
        { source: 'popup' },
      ),
    ).toBeNull();

    // Missing ok is not treated as success.
    const missingOk = buildScanEventFromPayload(
      { ioc: 'a.com', iocKind: 'domain' },
      { source: 'popup' },
    );
    expect(missingOk?.verdict).toBe('error');
  });

  it('maps pending peer cards to skipped in the event log', () => {
    const evt = buildScanEventFromPayload(
      {
        ok: true,
        ioc: 'a.com',
        iocKind: 'domain',
        presentation: {
          ioc: 'a.com',
          iocKind: 'domain',
          ok: true,
          cards: [{ id: 'usom', status: 'pending', detail: null }],
        },
      },
      { source: 'popup' },
    );
    expect(evt?.peers[0]?.status).toBe('skipped');
  });

  it('appendScanEvent writes through enqueueLocalDataWrite', async () => {
    const now = Date.now();
    const evt = buildScanEventFromPayload(
      { ok: true, ioc: 'a.com', iocKind: 'domain', threatLevel: 'clean' },
      { source: 'popup', now },
    );
    expect(evt).not.toBeNull();
    await appendScanEvent(evt!);
    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(setItemMock).toHaveBeenCalled();
    const call = setItemMock.mock.calls[0] ?? [];
    const written = (call.length >= 2 ? call[1] : call[0]) as ScanEvent[] | undefined;
    expect(Array.isArray(written)).toBe(true);
    expect(written?.[0]?.ioc).toBe('a.com');
  });

  it('appendScanEvents no-ops on empty list', async () => {
    await appendScanEvents([]);
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});
