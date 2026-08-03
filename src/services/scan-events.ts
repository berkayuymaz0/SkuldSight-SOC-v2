// Per-scan event log yazımı — Options dashboard chronolojik kayıt.

import { enqueueLocalDataWrite } from '@/services/analytics';
import { localStorage } from '@/services/storage';
import type { ScanPayload } from '@/shared/scan/legacy-payload';
import type { ScanPresentationCardView } from '@/shared/scan/presentation';
import {
  appendScanEventToList,
  appendScanEventsToList,
  createScanEventId,
  normalizeScanEvents,
  type ScanEvent,
  type ScanEventKind,
  type ScanEventPeer,
  type ScanEventPeerStatus,
  type ScanEventSource,
  type ScanEventVerdict,
} from '@/shared/scan-events';
import { STORAGE_KEYS } from '@/shared/storage-keys';

const EVENTS_STORAGE_KEY = STORAGE_KEYS.scanEvents;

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

/** Tek olayı storage'a yazar (enqueueLocalDataWrite kuyruğu). */
export function appendScanEvent(event: ScanEvent): Promise<void> {
  return enqueueLocalDataWrite(async () => {
    const current = await localStorage.getItem(EVENTS_STORAGE_KEY);
    const list = normalizeScanEvents(current);
    const next = appendScanEventToList(list, event);
    await localStorage.setItem(EVENTS_STORAGE_KEY, next);
  });
}

/** Birden fazla olayı tek yazımda ekler. */
export function appendScanEvents(events: ScanEvent[]): Promise<void> {
  if (!events.length) return Promise.resolve();
  return enqueueLocalDataWrite(async () => {
    const current = await localStorage.getItem(EVENTS_STORAGE_KEY);
    const list = normalizeScanEvents(current);
    const next = appendScanEventsToList(list, events);
    await localStorage.setItem(EVENTS_STORAGE_KEY, next);
  });
}
