// Per-scan event log — Options dashboard için capped chronolojik kayıt.
// Saf shared modül: @/services import etmez.

import { STORAGE_KEYS } from '@/shared/storage-keys';

export const SCAN_EVENTS_KEY = STORAGE_KEYS.scanEvents;
/** Cap vs chrome.storage.local 10MB (events + recent/batch history share quota; ~2–5MB at 5k). */
export const MAX_SCAN_EVENTS = 5000;
export const SCAN_EVENTS_DAYS_KEEP = 180;

export type ScanEventSource = 'popup' | 'content' | 'context' | 'batch' | 'sidepanel';

export type ScanEventKind = 'ip' | 'domain' | 'url' | 'file';

export type ScanEventVerdict = 'malicious' | 'suspicious' | 'clean' | 'unknown' | 'error';

export type ScanEventPeerStatus = 'ok' | 'error' | 'skipped' | 'disabled' | 'pending';

export interface ScanEventPeer {
  id: string;
  status: ScanEventPeerStatus;
  score?: number;
  errorKey?: string;
}

export interface ScanEvent {
  v: 1;
  id: string;
  ts: number;
  ioc: string;
  kind: ScanEventKind;
  verdict: ScanEventVerdict;
  source: ScanEventSource;
  durationMs?: number;
  errorKey?: string;
  peers: ScanEventPeer[];
}

const KIND_SET = new Set<ScanEventKind>(['ip', 'domain', 'url', 'file']);
const VERDICT_SET = new Set<ScanEventVerdict>([
  'malicious',
  'suspicious',
  'clean',
  'unknown',
  'error',
]);
const SOURCE_SET = new Set<ScanEventSource>([
  'popup',
  'content',
  'context',
  'batch',
  'sidepanel',
]);
const PEER_STATUS_SET = new Set<ScanEventPeerStatus>([
  'ok',
  'error',
  'skipped',
  'disabled',
  'pending',
]);

function pruneByAge(list: ScanEvent[], daysKeep: number, now = Date.now()): ScanEvent[] {
  const keep = Math.max(1, daysKeep);
  const cutoff = now - keep * 24 * 60 * 60 * 1000;
  return list.filter((e) => e.ts >= cutoff);
}

function normalizePeer(raw: unknown): ScanEventPeer | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const id = String(src.id ?? '').trim().slice(0, 40);
  if (!id) return null;
  const statusRaw = String(src.status ?? 'error');
  const status = PEER_STATUS_SET.has(statusRaw as ScanEventPeerStatus)
    ? (statusRaw as ScanEventPeerStatus)
    : 'error';
  const peer: ScanEventPeer = { id, status };
  if (src.score != null && Number.isFinite(Number(src.score))) {
    peer.score = Number(src.score);
  }
  if (src.errorKey) {
    peer.errorKey = String(src.errorKey).slice(0, 80);
  }
  return peer;
}

/** Tek bir ham kaydı güvenli ScanEvent'e çevirir; geçersizse null. */
export function normalizeScanEvent(raw: unknown): ScanEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const kindRaw = String(src.kind ?? '');
  if (!KIND_SET.has(kindRaw as ScanEventKind)) return null;
  const verdictRaw = String(src.verdict ?? 'unknown');
  const verdict = VERDICT_SET.has(verdictRaw as ScanEventVerdict)
    ? (verdictRaw as ScanEventVerdict)
    : 'unknown';
  const sourceRaw = String(src.source ?? 'popup');
  const source = SOURCE_SET.has(sourceRaw as ScanEventSource)
    ? (sourceRaw as ScanEventSource)
    : 'popup';
  const ioc = String(src.ioc ?? '').trim().slice(0, 512);
  if (!ioc) return null;
  const ts = Number(src.ts) || Date.now();
  const id = String(src.id ?? '').trim().slice(0, 80) || `evt-${ts}`;
  const peersRaw = Array.isArray(src.peers) ? src.peers : [];
  const peers: ScanEventPeer[] = [];
  for (const p of peersRaw.slice(0, 16)) {
    const peer = normalizePeer(p);
    if (peer) peers.push(peer);
  }
  const event: ScanEvent = {
    v: 1,
    id,
    ts,
    ioc,
    kind: kindRaw as ScanEventKind,
    verdict,
    source,
    peers,
  };
  if (src.durationMs != null && Number.isFinite(Number(src.durationMs))) {
    event.durationMs = Math.max(0, Math.round(Number(src.durationMs)));
  }
  if (src.errorKey) {
    event.errorKey = String(src.errorKey).slice(0, 80);
  }
  return event;
}

/** Ham storage listesini normalize eder, yaşa göre budar, cap uygular. */
export function normalizeScanEvents(
  raw: unknown,
  opts?: { max?: number; daysKeep?: number; now?: number },
): ScanEvent[] {
  const max = Math.max(1, opts?.max ?? MAX_SCAN_EVENTS);
  const daysKeep = opts?.daysKeep ?? SCAN_EVENTS_DAYS_KEEP;
  const now = opts?.now ?? Date.now();
  const list = Array.isArray(raw) ? raw : [];
  const out: ScanEvent[] = [];
  for (const item of list) {
    const e = normalizeScanEvent(item);
    if (e) out.push(e);
  }
  return pruneByAge(out, daysKeep, now).slice(0, max);
}

/** Yeni olayı listenin başına ekler; cap + yaş budaması uygular. */
export function appendScanEventToList(
  list: ScanEvent[],
  event: ScanEvent,
  opts?: { max?: number; daysKeep?: number; now?: number },
): ScanEvent[] {
  const max = Math.max(1, opts?.max ?? MAX_SCAN_EVENTS);
  const daysKeep = opts?.daysKeep ?? SCAN_EVENTS_DAYS_KEEP;
  const now = opts?.now ?? Date.now();
  const next = [event, ...list.filter((e) => e.id !== event.id)];
  return pruneByAge(next, daysKeep, now).slice(0, max);
}

/** Birden fazla olayı tek seferde ekler (batch) — O(n+m) prepend + id dedupe. */
export function appendScanEventsToList(
  list: ScanEvent[],
  events: ScanEvent[],
  opts?: { max?: number; daysKeep?: number; now?: number },
): ScanEvent[] {
  if (!events.length) return normalizeScanEvents(list, opts);
  const max = Math.max(1, opts?.max ?? MAX_SCAN_EVENTS);
  const daysKeep = opts?.daysKeep ?? SCAN_EVENTS_DAYS_KEEP;
  const now = opts?.now ?? Date.now();
  const seen = new Set<string>();
  const prepended: ScanEvent[] = [];
  // Newest first: iterate new events in given order (already newest-first from batch).
  for (const e of events) {
    if (!e?.id || seen.has(e.id)) continue;
    seen.add(e.id);
    prepended.push(e);
  }
  for (const e of list) {
    if (!e?.id || seen.has(e.id)) continue;
    seen.add(e.id);
    prepended.push(e);
  }
  return pruneByAge(prepended, daysKeep, now).slice(0, max);
}

let eventSeq = 0;

/** Benzersiz event id üretir. */
export function createScanEventId(ts = Date.now()): string {
  eventSeq = (eventSeq + 1) % 1_000_000;
  return `evt-${ts}-${eventSeq.toString(36)}`;
}

// ── Chunked storage layout ──────────────────────────────────────────────────
// `vtScanEvents` holds a small index; events live in `vtScanEvents.<id>` chunks
// (newest chunk first, newest event first inside a chunk). A scan rewrites only
// the head chunk + index instead of the whole 5k log (~2.5 MiB per scan before).

export const SCAN_EVENT_CHUNK_SIZE = 250;
/** Byte budget for the whole log (chrome.storage.local quota is shared with history). */
export const SCAN_EVENTS_BYTE_BUDGET = 3 * 1024 * 1024;

export interface ScanEventChunkRef {
  id: number;
  n: number;
  bytes: number;
  newestTs: number;
}

export interface ScanEventLogMeta {
  v: 2;
  nextId: number;
  /** Newest chunk first. */
  chunks: ScanEventChunkRef[];
}

export interface ScanEventLogPlan {
  meta: ScanEventLogMeta;
  /** Chunk key → events to store (newest first). */
  writes: Record<string, ScanEvent[]>;
  /** Chunk keys to delete after the writes. */
  removes: string[];
}

export interface ScanEventLogLimits {
  max?: number;
  bytes?: number;
  chunkSize?: number;
  daysKeep?: number;
  now?: number;
}

export function scanEventChunkKey(id: number): string {
  return `${SCAN_EVENTS_KEY}.${id}`;
}

export function emptyScanEventLogMeta(): ScanEventLogMeta {
  return { v: 2, nextId: 1, chunks: [] };
}

const MAX_CHUNK_REFS = 256;

/** Index from storage; null when absent, legacy (array) or corrupt. */
export function parseScanEventLogMeta(raw: unknown): ScanEventLogMeta | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  if (src.v !== 2 || !Array.isArray(src.chunks)) return null;
  const seen = new Set<number>();
  const chunks: ScanEventChunkRef[] = [];
  for (const item of src.chunks.slice(0, MAX_CHUNK_REFS)) {
    if (!item || typeof item !== 'object') continue;
    const ref = item as Record<string, unknown>;
    const id = Number(ref.id);
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    chunks.push({
      id,
      n: Math.max(0, Number(ref.n) || 0),
      bytes: Math.max(0, Number(ref.bytes) || 0),
      newestTs: Number(ref.newestTs) || 0,
    });
  }
  const maxId = chunks.reduce((m, c) => Math.max(m, c.id), 0);
  const nextId = Number(src.nextId);
  return { v: 2, nextId: Number.isSafeInteger(nextId) && nextId > maxId ? nextId : maxId + 1, chunks };
}

/** Normalizes one stored chunk without age/count pruning (the index decides). */
export function normalizeScanEventChunk(raw: unknown): ScanEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: ScanEvent[] = [];
  for (const item of raw) {
    const e = normalizeScanEvent(item);
    if (e) out.push(e);
  }
  return out;
}

const utf8 = new TextEncoder();

function describeChunk(ref: ScanEventChunkRef, list: ScanEvent[]): void {
  ref.n = list.length;
  ref.bytes = utf8.encode(JSON.stringify(list)).length;
  ref.newestTs = list.reduce((m, e) => Math.max(m, e.ts), 0);
}

/** Drops whole oldest chunks over the count, byte or age limits; the head chunk always stays. */
function enforceScanEventLimits(meta: ScanEventLogMeta, limits?: ScanEventLogLimits): number[] {
  const max = Math.max(1, limits?.max ?? MAX_SCAN_EVENTS);
  const budget = Math.max(1, limits?.bytes ?? SCAN_EVENTS_BYTE_BUDGET);
  const cutoff =
    (limits?.now ?? Date.now()) - Math.max(1, limits?.daysKeep ?? SCAN_EVENTS_DAYS_KEEP) * 86_400_000;
  let count = meta.chunks.reduce((s, c) => s + c.n, 0);
  let bytes = meta.chunks.reduce((s, c) => s + c.bytes, 0);
  const dropped: number[] = [];
  while (meta.chunks.length > 1) {
    const oldest = meta.chunks[meta.chunks.length - 1]!;
    // Keep the oldest chunk while it is still needed to reach `max` events.
    const overCount = count - oldest.n >= max;
    if (!overCount && bytes <= budget && oldest.newestTs >= cutoff) break;
    meta.chunks.pop();
    dropped.push(oldest.id);
    count -= oldest.n;
    bytes -= oldest.bytes;
  }
  return dropped;
}

function finishPlan(
  meta: ScanEventLogMeta,
  changed: Map<number, ScanEvent[]>,
  removed: number[],
  storedBelowId: number,
  limits?: ScanEventLogLimits,
): ScanEventLogPlan {
  for (const ref of meta.chunks) {
    const list = changed.get(ref.id);
    if (list) describeChunk(ref, list);
  }
  const dropped = [...removed, ...enforceScanEventLimits(meta, limits)];
  const live = new Set(meta.chunks.map((c) => c.id));
  const writes: Record<string, ScanEvent[]> = {};
  for (const [id, list] of changed) {
    if (live.has(id)) writes[scanEventChunkKey(id)] = list;
  }
  // Only chunks that exist in storage (ids below the old nextId) need a remove.
  const removes = dropped.filter((id) => !live.has(id) && id < storedBelowId).map(scanEventChunkKey);
  return { meta, writes, removes };
}

/**
 * Prepends `events` (newest first) to the log. `head` is the stored content of
 * `meta.chunks[0]`; only that chunk (and new ones) are rewritten.
 */
export function planScanEventLogAppend(
  current: ScanEventLogMeta,
  head: ScanEvent[],
  events: ScanEvent[],
  limits?: ScanEventLogLimits,
): ScanEventLogPlan {
  const chunkSize = Math.max(1, limits?.chunkSize ?? SCAN_EVENT_CHUNK_SIZE);
  const meta: ScanEventLogMeta = { v: 2, nextId: current.nextId, chunks: current.chunks.map((c) => ({ ...c })) };
  const changed = new Map<number, ScanEvent[]>();
  let headRef = meta.chunks[0];
  let headList = headRef ? [...head] : [];
  if (!headRef) {
    headRef = { id: meta.nextId++, n: 0, bytes: 0, newestTs: 0 };
    meta.chunks.unshift(headRef);
  }
  // Oldest new event first, so the newest one ends at the very front.
  for (let i = events.length - 1; i >= 0; i--) {
    if (headList.length >= chunkSize) {
      changed.set(headRef.id, headList);
      headRef = { id: meta.nextId++, n: 0, bytes: 0, newestTs: 0 };
      meta.chunks.unshift(headRef);
      headList = [];
    }
    headList.unshift(events[i]!);
  }
  changed.set(headRef.id, headList);
  return finishPlan(meta, changed, [], current.nextId, limits);
}

/** Replaces the whole log with `events` (newest first): migration and filtered clears. */
export function planScanEventLogRewrite(
  current: ScanEventLogMeta | null,
  events: ScanEvent[],
  limits?: ScanEventLogLimits,
): ScanEventLogPlan {
  const chunkSize = Math.max(1, limits?.chunkSize ?? SCAN_EVENT_CHUNK_SIZE);
  const old = current?.chunks.map((c) => c.id) ?? [];
  const meta: ScanEventLogMeta = { v: 2, nextId: current?.nextId ?? 1, chunks: [] };
  const changed = new Map<number, ScanEvent[]>();
  for (let i = 0; i < events.length; i += chunkSize) {
    const ref = { id: meta.nextId++, n: 0, bytes: 0, newestTs: 0 };
    meta.chunks.push(ref);
    changed.set(ref.id, events.slice(i, i + chunkSize));
  }
  return finishPlan(meta, changed, old, current?.nextId ?? 1, limits);
}

/** Quota recovery: drops the oldest half of the chunks (never the head). */
export function planScanEventLogShrink(current: ScanEventLogMeta): ScanEventLogPlan {
  const keep = Math.max(1, Math.ceil(current.chunks.length / 2));
  const meta: ScanEventLogMeta = { v: 2, nextId: current.nextId, chunks: current.chunks.slice(0, keep) };
  return { meta, writes: {}, removes: current.chunks.slice(keep).map((c) => scanEventChunkKey(c.id)) };
}

/** Reads the log in either layout (legacy array or chunked), newest first, deduped and capped. */
export async function readScanEventLog(
  get: (keys: string[]) => Promise<Record<string, unknown>>,
  opts?: { max?: number; daysKeep?: number; now?: number },
): Promise<ScanEvent[]> {
  const raw = (await get([SCAN_EVENTS_KEY]))[SCAN_EVENTS_KEY];
  if (Array.isArray(raw)) return normalizeScanEvents(raw, opts);
  const meta = parseScanEventLogMeta(raw);
  if (!meta?.chunks.length) return [];
  const keys = meta.chunks.map((c) => scanEventChunkKey(c.id));
  const data = await get(keys);
  const seen = new Set<string>();
  const all: ScanEvent[] = [];
  for (const key of keys) {
    for (const e of normalizeScanEventChunk(data[key])) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      all.push(e);
    }
  }
  return normalizeScanEvents(all, opts);
}
