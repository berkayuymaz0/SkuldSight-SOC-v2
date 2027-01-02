// Per-scan event log yazımı — Options dashboard chronolojik kayıt.

import { enqueueLocalDataWrite } from '@/services/analytics';
import { storageGet, storageRemove, storageSet } from '@/services/storage';
import { logBackgroundError } from '@/shared/log-background-error';
import type { ScanPayload } from '@/shared/scan/legacy-payload';
import type { ScanPresentationCardView } from '@/shared/scan/presentation';
import {
  SCAN_EVENTS_KEY,
  createScanEventId,
  emptyScanEventLogMeta,
  normalizeScanEventChunk,
  normalizeScanEvents,
  parseScanEventLogMeta,
  planScanEventLogAppend,
  planScanEventLogRewrite,
  planScanEventLogShrink,
  readScanEventLog,
  scanEventChunkKey,
  type ScanEvent,
  type ScanEventLogMeta,
  type ScanEventLogPlan,
  type ScanEventKind,
  type ScanEventPeer,
  type ScanEventPeerStatus,
  type ScanEventSource,
  type ScanEventVerdict,
} from '@/shared/scan-events';

function asKind(raw: unknown): ScanEventKind | null {
  const k = String(raw ?? '');
  if (k === 'ip' || k === 'domain' || k === 'url' || k === 'file') return k;
  return null;
}

function asSource(raw: string): ScanEventSource {
  if (
    raw === 'popup' ||
    raw === 'content' ||
    raw === 'context' ||
    raw === 'batch' ||
    raw === 'sidepanel'
  ) {
    return raw;
  }
  return 'popup';
}

function asVerdict(payload: ScanPayload, ok: boolean): ScanEventVerdict {
  if (!ok) return 'error';
  const level = String(payload.threatLevel ?? '');
  if (level === 'malicious' || level === 'suspicious' || level === 'clean') {
    return level;
  }
  return 'unknown';
}

function peersFromPayload(payload: ScanPayload): ScanEventPeer[] {
  const cards = payload.presentation?.cards;
  if (!Array.isArray(cards) || !cards.length) return [];
  const out: ScanEventPeer[] = [];
  for (const card of cards.slice(0, 16)) {
    const view = card as ScanPresentationCardView;
    const id = String(view?.id ?? '').trim();
    if (!id) continue;
    const statusRaw = String(view.status ?? 'error');
    // Persist only terminal peer statuses in the event log.
    let status: ScanEventPeerStatus;
    if (
      statusRaw === 'ok' ||
      statusRaw === 'error' ||
      statusRaw === 'skipped' ||
      statusRaw === 'disabled'
    ) {
      status = statusRaw;
    } else if (statusRaw === 'pending') {
      status = 'skipped';
    } else {
      status = 'error';
    }
    const peer: ScanEventPeer = { id, status };
    const score = view.signals?.score;
    if (score != null && Number.isFinite(Number(score))) {
      peer.score = Number(score);
    }
    if (view.errorKey) {
      peer.errorKey = String(view.errorKey).slice(0, 80);
    }
    out.push(peer);
  }
  return out;
}

export interface BuildScanEventOptions {
  source: string;
  startedAt?: number;
  now?: number;
}

/** Scan payload'ından (başarılı veya hatalı) ScanEvent üretir. */
export function buildScanEventFromPayload(
  payload: ScanPayload,
  opts: BuildScanEventOptions,
): ScanEvent | null {
  const ioc = String(payload.ioc ?? '').trim();
  const kind = asKind(payload.iocKind);
  if (!ioc || !kind) return null;
  const now = opts.now ?? Date.now();
  const ok = payload.ok === true;
  const event: ScanEvent = {
    v: 1,
    id: createScanEventId(now),
    ts: now,
    ioc: ioc.slice(0, 512),
    kind,
    verdict: asVerdict(payload, ok),
    source: asSource(opts.source),
    peers: peersFromPayload(payload),
  };
  if (opts.startedAt != null && Number.isFinite(opts.startedAt)) {
    event.durationMs = Math.max(0, now - Number(opts.startedAt));
  }
  if (!ok && payload.errorKey) {
    event.errorKey = String(payload.errorKey).slice(0, 80);
  }
  return event;
}

function isQuotaError(err: unknown): boolean {
  return /quota/i.test(String((err as Error)?.message ?? err));
}

async function applyPlan(plan: ScanEventLogPlan): Promise<void> {
  // Index first: it never points at a chunk that is about to be removed.
  await storageSet({ [SCAN_EVENTS_KEY]: plan.meta, ...plan.writes });
  if (plan.removes.length) await storageRemove(plan.removes);
}

/** Current index; a legacy single-array log is migrated to chunks on first touch. */
async function loadIndex(): Promise<ScanEventLogMeta> {
  const raw = (await storageGet([SCAN_EVENTS_KEY]))[SCAN_EVENTS_KEY];
  if (Array.isArray(raw)) {
    const plan = planScanEventLogRewrite(null, normalizeScanEvents(raw));
    await applyPlan(plan);
    return plan.meta;
  }
  return parseScanEventLogMeta(raw) ?? emptyScanEventLogMeta();
}

/**
 * Runs a log write; on a storage quota error drops the oldest half of the log
 * (freeing space for every other writer too) and retries once.
 */
async function withQuotaRecovery(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    logBackgroundError('scanEvents:quota', err);
    await applyPlan(planScanEventLogShrink(await loadIndex()));
    await write();
  }
}

async function appendInChain(events: ScanEvent[]): Promise<void> {
  await withQuotaRecovery(async () => {
    const meta = await loadIndex();
    const headRef = meta.chunks[0];
    const head = headRef
      ? normalizeScanEventChunk((await storageGet([scanEventChunkKey(headRef.id)]))[scanEventChunkKey(headRef.id)])
      : [];
    await applyPlan(planScanEventLogAppend(meta, head, events));
  });
}

/** Tek olayı storage'a yazar (enqueueLocalDataWrite kuyruğu). */
export function appendScanEvent(event: ScanEvent): Promise<void> {
  return enqueueLocalDataWrite(() => appendInChain([event]));
}

/** Birden fazla olayı (en yeni önce) tek yazımda ekler. */
export function appendScanEvents(events: ScanEvent[]): Promise<void> {
  if (!events.length) return Promise.resolve();
  return enqueueLocalDataWrite(() => appendInChain(events));
}

/**
 * Must run inside enqueueLocalDataWrite. Without `keep` the whole log is removed;
 * otherwise it is rewritten with the events `keep` accepts.
 */
export async function clearScanEventLogInChain(keep?: (event: ScanEvent) => boolean): Promise<void> {
  const meta = await loadIndex();
  if (!keep) {
    await storageRemove([SCAN_EVENTS_KEY, ...meta.chunks.map((c) => scanEventChunkKey(c.id))]);
    return;
  }
  const events = (await readScanEventLog(storageGet)).filter(keep);
  await applyPlan(planScanEventLogRewrite(meta, events));
}
