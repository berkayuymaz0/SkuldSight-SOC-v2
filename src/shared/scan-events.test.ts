import { describe, expect, it } from 'vitest';

import {
  appendScanEventToList,
  appendScanEventsToList,
  createScanEventId,
  MAX_SCAN_EVENTS,
  normalizeScanEvent,
  normalizeScanEvents,
  SCAN_EVENTS_DAYS_KEEP,
  SCAN_EVENTS_KEY,
  emptyScanEventLogMeta,
  parseScanEventLogMeta,
  planScanEventLogAppend,
  planScanEventLogRewrite,
  planScanEventLogShrink,
  readScanEventLog,
  scanEventChunkKey,
  type ScanEvent,
} from '@/shared/scan-events';

const MS_DAY = 24 * 60 * 60 * 1000;

function makeEvent(partial: Partial<ScanEvent> & Pick<ScanEvent, 'ioc' | 'kind'>): ScanEvent {
  return {
    v: 1,
    id: partial.id ?? createScanEventId(partial.ts ?? 1),
    ts: partial.ts ?? Date.now(),
    ioc: partial.ioc,
    kind: partial.kind,
    verdict: partial.verdict ?? 'clean',
    source: partial.source ?? 'popup',
    peers: partial.peers ?? [],
    durationMs: partial.durationMs,
    errorKey: partial.errorKey,
  };
}

describe('scan-events', () => {
  it('normalizes valid events and drops invalid ones', () => {
    const ok = makeEvent({ ioc: '1.2.3.4', kind: 'ip', verdict: 'malicious' });
    const list = normalizeScanEvents([ok, { foo: 1 }, null, 'x']);
    expect(list).toHaveLength(1);
    expect(list[0]?.ioc).toBe('1.2.3.4');
    expect(list[0]?.verdict).toBe('malicious');
  });

  it('caps list length and prunes by age', () => {
    const now = Date.now();
    const fresh = makeEvent({
      id: 'fresh',
      ioc: 'a.com',
      kind: 'domain',
      ts: now,
    });
    const old = makeEvent({
      id: 'old',
      ioc: 'b.com',
      kind: 'domain',
      ts: now - 90 * MS_DAY,
    });
    const pruned = normalizeScanEvents([fresh, old], { daysKeep: 60, now });
    expect(pruned.map((e) => e.id)).toEqual(['fresh']);

    const many = Array.from({ length: 20 }, (_, i) =>
      makeEvent({ id: `e${i}`, ioc: `i${i}.com`, kind: 'domain', ts: now - i }),
    );
    const capped = normalizeScanEvents(many, { max: 5, now });
    expect(capped).toHaveLength(5);
  });

  it('uses default retention: keeps within window, drops beyond, caps at MAX_SCAN_EVENTS', () => {
    expect(MAX_SCAN_EVENTS).toBe(5000);
    expect(SCAN_EVENTS_DAYS_KEEP).toBe(180);

    const now = Date.now();
    const keep = makeEvent({
      id: 'keep',
      ioc: 'keep.com',
      kind: 'domain',
      ts: now - 179 * MS_DAY,
    });
    const drop = makeEvent({
      id: 'drop',
      ioc: 'drop.com',
      kind: 'domain',
      ts: now - 181 * MS_DAY,
    });
    const pruned = normalizeScanEvents([keep, drop], { now });
    expect(pruned.map((e) => e.id)).toEqual(['keep']);

    const overCap = Array.from({ length: MAX_SCAN_EVENTS + 3 }, (_, i) =>
      makeEvent({ id: `c${i}`, ioc: `c${i}.com`, kind: 'domain', ts: now - i }),
    );
    expect(normalizeScanEvents(overCap, { now })).toHaveLength(MAX_SCAN_EVENTS);
  });

  it('prepends new events and dedupes by id', () => {
    const now = Date.now();
    const a = makeEvent({ id: 'a', ioc: 'a.com', kind: 'domain', ts: now });
    const b = makeEvent({ id: 'b', ioc: 'b.com', kind: 'domain', ts: now - 1 });
    const next = appendScanEventToList([b], a);
    expect(next.map((e) => e.id)).toEqual(['a', 'b']);
    const replaced = appendScanEventToList(next, { ...a, ioc: 'a2.com' });
    expect(replaced).toHaveLength(2);
    expect(replaced[0]?.ioc).toBe('a2.com');
  });

  it('normalizeScanEvent rejects unknown kind', () => {
    expect(normalizeScanEvent({ ioc: 'x', kind: 'hash', verdict: 'clean', source: 'popup' })).toBeNull();
  });

  it('appendScanEventsToList prepends batch in O(n) with id dedupe', () => {
    const now = Date.now();
    const existing = [
      makeEvent({ id: 'old', ioc: 'old.com', kind: 'domain', ts: now - 10 }),
      makeEvent({ id: 'dup', ioc: 'dup-old.com', kind: 'domain', ts: now - 20 }),
    ];
    const incoming = [
      makeEvent({ id: 'new1', ioc: 'a.com', kind: 'domain', ts: now }),
      makeEvent({ id: 'dup', ioc: 'dup-new.com', kind: 'domain', ts: now - 1 }),
      makeEvent({ id: 'new2', ioc: 'b.com', kind: 'domain', ts: now - 2 }),
    ];
    const next = appendScanEventsToList(existing, incoming, { now, daysKeep: 60 });
    expect(next.map((e) => e.id)).toEqual(['new1', 'dup', 'new2', 'old']);
    expect(next.find((e) => e.id === 'dup')?.ioc).toBe('dup-new.com');
  });

  it('drops empty ioc and NaN-safe duration on normalize', () => {
    expect(normalizeScanEvent({ ioc: '  ', kind: 'ip', verdict: 'clean' })).toBeNull();
    const e = normalizeScanEvent({
      ioc: '1.2.3.4',
      kind: 'ip',
      verdict: 'clean',
      ts: Number.NaN,
      durationMs: '12',
    });
    expect(e?.durationMs).toBe(12);
    expect(Number.isFinite(e?.ts)).toBe(true);
  });
});

describe('chunked scan event log planning', () => {
  const ev = (i: number, ts: number): ScanEvent => ({
    v: 1, id: `e${i}`, ts, ioc: `h${i}.example`, kind: 'domain', verdict: 'clean', source: 'popup', peers: [],
  });

  it('rolls over to a new head chunk and keeps newest-first order', () => {
    const now = Date.now();
    let meta = emptyScanEventLogMeta();
    const chunks = new Map<string, ScanEvent[]>();
    for (let i = 0; i < 7; i++) {
      const head = meta.chunks[0] ? chunks.get(scanEventChunkKey(meta.chunks[0].id)) ?? [] : [];
      const plan = planScanEventLogAppend(meta, head, [ev(i, now + i)], { chunkSize: 3 });
      for (const [k, v] of Object.entries(plan.writes)) chunks.set(k, v);
      for (const k of plan.removes) chunks.delete(k);
      meta = plan.meta;
    }
    expect(meta.chunks.map((c) => c.n)).toEqual([1, 3, 3]);
    const all = meta.chunks.flatMap((c) => chunks.get(scanEventChunkKey(c.id)) ?? []);
    expect(all.map((e) => e.id)).toEqual(['e6', 'e5', 'e4', 'e3', 'e2', 'e1', 'e0']);
  });

  it('drops whole oldest chunks past the count, byte and age limits but never the head', async () => {
    const now = Date.now();
    const old = now - 200 * 86_400_000;
    const events = [ev(5, now), ev(4, now), ev(3, now), ev(2, old), ev(1, old)];
    // Chunks [e5,e4] [e3,e2] [e1]: only the fully expired chunk goes; the reader trims e2 by age.
    const byAge = planScanEventLogRewrite(null, events, { chunkSize: 2, now });
    expect(byAge.meta.chunks.map((c) => c.n)).toEqual([2, 2]);
    expect(byAge.removes).toEqual([]);
    const stored = { [SCAN_EVENTS_KEY]: byAge.meta, ...byAge.writes } as Record<string, unknown>;
    const ids = (await readScanEventLog(async (keys) => Object.fromEntries(keys.map((k) => [k, stored[k]])), { now }))
      .map((e) => e.id);
    expect(ids).toEqual(['e5', 'e4', 'e3']);
    const byCount = planScanEventLogRewrite(null, events.map((e) => ({ ...e, ts: now })), { chunkSize: 2, max: 3, now });
    expect(byCount.meta.chunks.map((c) => c.n)).toEqual([2, 2]);
    const byBytes = planScanEventLogRewrite(null, events.map((e) => ({ ...e, ts: now })), { chunkSize: 2, bytes: 1, now });
    expect(byBytes.meta.chunks.map((c) => c.n)).toEqual([2]);
    expect(Object.keys(byBytes.writes)).toEqual([scanEventChunkKey(byBytes.meta.chunks[0]!.id)]);
  });

  it('rewrite removes every previous chunk key and never reuses ids', () => {
    const first = planScanEventLogRewrite(null, [ev(2, Date.now()), ev(1, Date.now())], { chunkSize: 1 });
    const second = planScanEventLogRewrite(first.meta, [ev(3, Date.now())], { chunkSize: 1 });
    expect(second.removes.sort()).toEqual(first.meta.chunks.map((c) => scanEventChunkKey(c.id)).sort());
    expect(second.meta.chunks[0]!.id).toBeGreaterThan(Math.max(...first.meta.chunks.map((c) => c.id)));
  });

  it('shrink keeps the newest half', () => {
    const plan = planScanEventLogRewrite(null, [1, 2, 3, 4, 5].map((i) => ev(i, Date.now())), { chunkSize: 1 });
    const shrink = planScanEventLogShrink(plan.meta);
    expect(shrink.meta.chunks.map((c) => c.id)).toEqual(plan.meta.chunks.slice(0, 3).map((c) => c.id));
    expect(shrink.removes).toHaveLength(2);
  });

  it('treats corrupt or legacy index values safely', async () => {
    expect(parseScanEventLogMeta([])).toBeNull();
    expect(parseScanEventLogMeta({ v: 1, chunks: [] })).toBeNull();
    const parsed = parseScanEventLogMeta({ v: 2, nextId: 1, chunks: [{ id: 4 }, { id: 4 }, { id: -1 }, null] });
    expect(parsed?.chunks.map((c) => c.id)).toEqual([4]);
    expect(parsed?.nextId).toBe(5);
    const get = async (keys: string[]) =>
      Object.fromEntries(keys.map((k) => [k, k === SCAN_EVENTS_KEY ? { v: 2, chunks: [{ id: 1 }, { id: 2 }] } : [ev(1, Date.now())]]));
    expect((await readScanEventLog(get)).map((e) => e.id)).toEqual(['e1']);
  });
});
