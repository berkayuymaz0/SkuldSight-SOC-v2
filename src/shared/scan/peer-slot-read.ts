// Presentation-first peer field reads — slot/card prefer, flat fallback (strangler dual-read).

import type { PeerSignals } from '@/core/integrations/peer-data';
import { peerSlotStatus } from '@/shared/scan/peer-status';

export type PeerSlotLike = {
  status?: string;
  signals?: unknown;
  detail?: unknown;
  error?: string;
  errorKey?: string;
};

/** Loose payload shape compatible with ScanResultPayload dual-read. */
export type PeerReadPayload = {
  peerSlots?: Record<string, PeerSlotLike | undefined> | null;
  presentation?: {
    cards?: Array<{
      id: string;
      status?: string;
      signals?: unknown;
      detail?: unknown;
      error?: string;
      errorKey?: string;
    }>;
  } | null;
  abuseipdb?: unknown;
  usom?: unknown;
  stats?: unknown;
  vtUnavailable?: boolean;
} | null | undefined;

function asRecord(v: unknown): Record<string, unknown> | undefined {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return v as Record<string, unknown>;
  }
  return undefined;
}

function presentationCard(
  payload: PeerReadPayload,
  id: string,
): PeerSlotLike & { id?: string } | undefined {
  const cards = payload?.presentation?.cards;
  if (!Array.isArray(cards)) {
    return undefined;
  }
  return cards.find((c) => c.id === id);
}

/** Prefer peerSlots[id], else presentation.cards[id]. */
export function getPeerSlot(payload: PeerReadPayload, id: string): PeerSlotLike | undefined {
  const fromSlots = payload?.peerSlots?.[id];
  if (fromSlots && typeof fromSlots === 'object') {
    return fromSlots;
  }
  const card = presentationCard(payload, id);
  if (!card) {
    return undefined;
  }
  return {
    status: card.status,
    signals: card.signals,
    detail: card.detail,
    error: card.error,
    errorKey: card.errorKey,
  };
}

export function peerSignals(payload: PeerReadPayload, id: string): PeerSignals | undefined {
  const slot = getPeerSlot(payload, id);
  const s = slot?.signals;
  if (s && typeof s === 'object') {
    return s as PeerSignals;
  }
  return undefined;
}

function unwrapNamedDetail(
  detail: Record<string, unknown> | undefined,
  key: string,
): Record<string, unknown> | undefined {
  if (!detail) {
    return undefined;
  }
  const nested = asRecord(detail[key]);
  if (nested) {
    return nested;
  }
  // Bare enrichment object (ok/score/listed/error) without envelope key.
  if (
    'ok' in detail ||
    'score' in detail ||
    'listed' in detail ||
    'error' in detail ||
    'applicable' in detail
  ) {
    return detail;
  }
  return undefined;
}

/**
 * Abuse enrichment — peerSlots/presentation detail|signals first, flat abuseipdb fallback.
 */
export function resolveAbuseDetail(
  payload: PeerReadPayload,
): Record<string, unknown> | undefined {
  const slot = getPeerSlot(payload, 'abuse');
  const fromDetail = unwrapNamedDetail(asRecord(slot?.detail), 'abuseipdb');
  if (fromDetail) {
    return fromDetail;
  }
  const signals = peerSignals(payload, 'abuse');
  if (signals && typeof signals.score === 'number') {
    return {
      ok: (slot?.status ?? peerSlotStatus(payload, 'abuse')) !== 'error',
      score: signals.score,
      ...(slot?.error ? { error: slot.error } : {}),
      ...(slot?.errorKey ? { errorKey: slot.errorKey } : {}),
    };
  }
  if (slot && (slot.status === 'error' || slot.error || slot.errorKey)) {
    return {
      ok: false,
      error: slot.error || 'failed',
      ...(slot.errorKey ? { errorKey: slot.errorKey } : {}),
    };
  }
  return asRecord(payload?.abuseipdb);
}

/**
 * USOM lookup — peerSlots/presentation detail|signals first, flat usom fallback.
 */
export function resolveUsomDetail(
  payload: PeerReadPayload,
): Record<string, unknown> | undefined {
  const slot = getPeerSlot(payload, 'usom');
  const fromDetail = unwrapNamedDetail(asRecord(slot?.detail), 'usom');
  if (fromDetail) {
    return fromDetail;
  }
  const signals = peerSignals(payload, 'usom');
  if (signals && typeof signals.listed === 'boolean') {
    return {
      ok: (slot?.status ?? peerSlotStatus(payload, 'usom')) !== 'error',
      listed: signals.listed,
      ...(slot?.error ? { error: slot.error } : {}),
      ...(slot?.errorKey ? { errorKey: slot.errorKey } : {}),
    };
  }
  if (slot && (slot.status === 'error' || slot.error || slot.errorKey)) {
    return {
      ok: false,
      listed: false,
      error: slot.error || 'failed',
      ...(slot.errorKey ? { errorKey: slot.errorKey } : {}),
    };
  }
  return asRecord(payload?.usom);
}

/** VT engine stats — slot/presentation detail.stats first, flat stats fallback. */
export function resolveVtStats(
  payload: PeerReadPayload,
): Record<string, number | undefined> | undefined {
  const slot = getPeerSlot(payload, 'vt');
  const detail = asRecord(slot?.detail);
  const fromDetail = detail?.stats;
  if (fromDetail && typeof fromDetail === 'object') {
    return fromDetail as Record<string, number | undefined>;
  }
  if (payload?.stats && typeof payload.stats === 'object') {
    return payload.stats as Record<string, number | undefined>;
  }
  return undefined;
}

export function peerHasRenderableData(payload: PeerReadPayload, id: string): boolean {
  if (id === 'abuse') {
    return !!resolveAbuseDetail(payload);
  }
  if (id === 'usom') {
    return !!resolveUsomDetail(payload);
  }
  if (id === 'vt') {
    return !!(resolveVtStats(payload) || payload?.vtUnavailable);
  }
  const slot = getPeerSlot(payload, id);
  return slot?.detail != null || slot?.status === 'ok' || slot?.status === 'error';
}
