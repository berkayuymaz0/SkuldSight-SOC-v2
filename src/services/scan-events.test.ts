import { beforeEach, describe, expect, it, vi } from 'vitest';

const enqueueMock = vi.fn(async (fn: () => Promise<void>) => fn());
const store = new Map<string, unknown>();
const setCalls: Array<Record<string, unknown>> = [];
let failNextSetWith: string | null = null;

vi.mock('@/services/analytics', () => ({
  enqueueLocalDataWrite: (fn: () => Promise<void>) => enqueueMock(fn),
}));

vi.mock('@/shared/log-background-error', () => ({ logBackgroundError: vi.fn() }));

vi.mock('@/services/storage', () => ({
  storageGet: async (keys: string[]) =>
    Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, structuredClone(store.get(k))])),
  storageSet: async (values: Record<string, unknown>) => {
    if (failNextSetWith) {
      const message = failNextSetWith;
      failNextSetWith = null;
      throw new Error(message);
    }
    setCalls.push(values);
    for (const [k, v] of Object.entries(values)) store.set(k, structuredClone(v));
  },
  storageRemove: async (keys: string | string[]) => {
    for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
  },
}));

import {
  appendScanEvent,
  appendScanEvents,
  buildScanEventFromPayload,
  clearScanEventLogInChain,
} from '@/services/scan-events';
import {
  MAX_SCAN_EVENTS,
  readScanEventLog,
  SCAN_EVENTS_KEY,
  type ScanEvent,
} from '@/shared/scan-events';

const read = () => readScanEventLog(async (keys) =>
  Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)])));

function makeEvent(i: number, source: ScanEvent['source'] = 'popup'): ScanEvent {
  return {
    v: 1, id: `evt-${i}`, ts: Date.now() - (100_000 - i) * 1000, ioc: `https://host-${i}.example/path`,
    kind: 'url', verdict: 'clean', source, durationMs: 900,
    peers: ['vt', 'abuse', 'urlscan', 'otx', 'threatfox', 'urlhaus', 'malwarebazaar', 'usom']
      .map((id) => ({ id, status: 'ok' as const, score: 0 })),
  };
}

const bytesOf = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

describe('services/scan-events', () => {
  beforeEach(() => {
    enqueueMock.mockClear();
    store.clear();
    setCalls.length = 0;
    failNextSetWith = null;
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
    const events = await read();
    expect(events.map((e) => e.ioc)).toEqual(['a.com']);
  });

  it('appendScanEvents no-ops on empty list', async () => {
    await appendScanEvents([]);
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});

describe('services/scan-events chunked log', () => {
  beforeEach(() => {
    store.clear();
    setCalls.length = 0;
    failNextSetWith = null;
  });

  async function fillFull(): Promise<ScanEvent[]> {
    const events = Array.from({ length: MAX_SCAN_EVENTS }, (_, i) => makeEvent(i)).reverse();
    await appendScanEvents(events);
    return events;
  }

  it('a single scan rewrites only the index and the head chunk of a full log', async () => {
    await fillFull();
    const total = [...store.entries()].reduce((s, [, v]) => s + bytesOf(v), 0);
    setCalls.length = 0;
    await appendScanEvent(makeEvent(100_001));
    const written = setCalls.reduce((s, call) => s + bytesOf(call), 0);
    expect(total).toBeGreaterThan(2 * 1024 * 1024);
    expect(written).toBeLessThan(200 * 1024);
    const events = await read();
    expect(events[0]?.id).toBe('evt-100001');
    expect(events).toHaveLength(MAX_SCAN_EVENTS);
  });

  it('keeps the whole log under the byte budget', async () => {
    await fillFull();
    await appendScanEvents(Array.from({ length: 3000 }, (_, i) => makeEvent(200_000 + i)).reverse());
    const total = [...store.entries()].reduce((s, [, v]) => s + bytesOf(v), 0);
    expect(total).toBeLessThanOrEqual(3 * 1024 * 1024 + 200 * 1024);
    expect((await read())[0]?.id).toBe('evt-202999');
  });

  it('migrates a legacy single-array log on the first write without losing events', async () => {
    const legacy = Array.from({ length: 600 }, (_, i) => makeEvent(i)).reverse();
    store.set(SCAN_EVENTS_KEY, legacy);
    expect((await read()).map((e) => e.id)).toEqual(legacy.map((e) => e.id));
    await appendScanEvent(makeEvent(5000));
    expect(Array.isArray(store.get(SCAN_EVENTS_KEY))).toBe(false);
    const ids = (await read()).map((e) => e.id);
    expect(ids).toEqual(['evt-5000', ...legacy.map((e) => e.id)]);
  });

  it('recovers from a storage quota error by dropping the oldest half and retrying once', async () => {
    await fillFull();
    failNextSetWith = 'QUOTA_BYTES quota exceeded';
    await appendScanEvent(makeEvent(300_000));
    const events = await read();
    expect(events[0]?.id).toBe('evt-300000');
    expect(events.length).toBeLessThan(MAX_SCAN_EVENTS);
    expect(events.length).toBeGreaterThan(MAX_SCAN_EVENTS / 3);
  });

  it('does not swallow non-quota storage errors', async () => {
    failNextSetWith = 'IO error';
    await expect(appendScanEvent(makeEvent(1))).rejects.toThrow('IO error');
  });

  it('clears all chunks, or rewrites keeping only accepted events', async () => {
    await appendScanEvents([makeEvent(3, 'batch'), makeEvent(2), makeEvent(1, 'batch')]);
    await clearScanEventLogInChain((e) => e.source !== 'batch');
    expect((await read()).map((e) => e.id)).toEqual(['evt-2']);
    await fillFull();
    await clearScanEventLogInChain();
    expect([...store.keys()].filter((k) => k.startsWith(SCAN_EVENTS_KEY))).toEqual([]);
    expect(await read()).toEqual([]);
  });
});
