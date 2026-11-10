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
