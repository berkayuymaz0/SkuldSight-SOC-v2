import { describe, expect, it } from 'vitest';

import {
  appendScanEventToList,
  appendScanEventsToList,
  createScanEventId,
  MAX_SCAN_EVENTS,
  normalizeScanEvent,
  normalizeScanEvents,
  SCAN_EVENTS_DAYS_KEEP,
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
