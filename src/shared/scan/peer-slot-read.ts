// Presentation-first peer field reads — slot/card prefer, flat fallback (strangler dual-read).

import type { PeerSignals } from '@/core/integrations/peer-data';
import {
  isPeerPending,
  peerSlotStatus,
  type PeerSlotLike,
  type PeerSlotStatus,
} from '@/shared/scan/peer-status';

export type { PeerSlotLike, PeerSlotStatus };

/** Loose payload shape compatible with ScanResultPayload dual-read. */
export type PeerReadPayload = {
  peerSlots?: Record<string, PeerSlotLike | undefined> | null;
  pendingPeers?: string[];
  asyncPeersPending?: boolean;
  presentation?: {
    cards?: Array<{
      id: string;
      status?: PeerSlotStatus | string;
      signals?: unknown;
      detail?: unknown;
      error?: string;
      errorKey?: string;
      errorVars?: Record<string, string | number>;
    }>;
  } | null;
  abuseipdb?: unknown;
  usom?: unknown;
  stats?: unknown;
  details?: unknown;
  permalink?: unknown;
  hero?: unknown;
  reputation?: unknown;
  threatContext?: unknown;
  threatSeverity?: unknown;
  analysisFreshness?: unknown;
  engineBreakdown?: unknown;
  sandboxVerdicts?: unknown;
  mitreTechniques?: unknown;
  relationshipPreview?: unknown;
  relationshipPreviewSecondary?: unknown;
  vtObjectId?: unknown;
  threatLevelVt?: unknown;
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
    ...(card.errorVars ? { errorVars: card.errorVars } : {}),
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

function mergeSlotErrorFields(
  fromDetail: Record<string, unknown>,
  slot: PeerSlotLike | undefined,
): Record<string, unknown> {
  return {
    ...fromDetail,
    ...(slot?.status === 'error' ? { ok: false } : {}),
    ...(fromDetail.errorKey || !slot?.errorKey ? {} : { errorKey: slot.errorKey }),
    ...(fromDetail.errorVars || !slot?.errorVars ? {} : { errorVars: slot.errorVars }),
    ...(fromDetail.error || !slot?.error ? {} : { error: slot.error }),
  };
}

/**
 * Abuse enrichment — peerSlots/presentation detail|signals first, flat abuseipdb fallback.
 * Pending peers must not fall back to a stale flat bag (e.g. prior timeout) — return undefined
 * so UI shows the checking state until the live slot resolves.
 */
export function resolveAbuseDetail(
  payload: PeerReadPayload,
): Record<string, unknown> | undefined {
  if (isPeerPending(payload, 'abuse')) {
    return undefined;
  }
  const slot = getPeerSlot(payload, 'abuse');
  const status = slot?.status ?? peerSlotStatus(payload, 'abuse');
  if (status === 'disabled' || status === 'skipped') return undefined;
  const fromDetail = unwrapNamedDetail(asRecord(slot?.detail), 'abuseipdb');
  if (fromDetail) {
    return mergeSlotErrorFields(fromDetail, slot);
  }
  const signals = peerSignals(payload, 'abuse');
  if (signals && typeof signals.score === 'number') {
    return {
      ok: status !== 'error',
      score: signals.score,
      ...(slot?.error ? { error: slot.error } : {}),
      ...(slot?.errorKey ? { errorKey: slot.errorKey } : {}),
      ...(slot?.errorVars ? { errorVars: slot.errorVars } : {}),
    };
  }
  if (slot && (status === 'error' || slot.error || slot.errorKey)) {
    return {
      ok: false,
      error: slot.error || 'failed',
      ...(slot.errorKey ? { errorKey: slot.errorKey } : {}),
      ...(slot.errorVars ? { errorVars: slot.errorVars } : {}),
    };
  }
  return asRecord(payload?.abuseipdb);
}

/**
 * USOM lookup — peerSlots/presentation detail|signals first, flat usom fallback.
 * Pending peers must not fall back to a stale flat bag (e.g. prior errorPeerTimeout).
 */
export function resolveUsomDetail(
  payload: PeerReadPayload,
): Record<string, unknown> | undefined {
  if (isPeerPending(payload, 'usom')) {
    return undefined;
  }
  const slot = getPeerSlot(payload, 'usom');
  const status = slot?.status ?? peerSlotStatus(payload, 'usom');
  if (status === 'disabled' || status === 'skipped') return undefined;
  const fromDetail = unwrapNamedDetail(asRecord(slot?.detail), 'usom');
  if (fromDetail) {
    return mergeSlotErrorFields(fromDetail, slot);
  }
  const signals = peerSignals(payload, 'usom');
  if (signals && typeof signals.listed === 'boolean') {
    return {
      ok: status !== 'error',
      listed: signals.listed,
      ...(slot?.error ? { error: slot.error } : {}),
      ...(slot?.errorKey ? { errorKey: slot.errorKey } : {}),
      ...(slot?.errorVars ? { errorVars: slot.errorVars } : {}),
    };
  }
  if (slot && (status === 'error' || slot.error || slot.errorKey)) {
    return {
      ok: false,
      listed: false,
      error: slot.error || 'failed',
      ...(slot.errorKey ? { errorKey: slot.errorKey } : {}),
      ...(slot.errorVars ? { errorVars: slot.errorVars } : {}),
    };
  }
  return asRecord(payload?.usom);
}

/** Canonical-only peer detail reader with slot error propagation. */
export function resolvePeerDetail(
  payload: PeerReadPayload,
  id: string,
  nestedKey = id,
): Record<string, unknown> | undefined {
  if (isPeerPending(payload, id)) {
    return undefined;
  }
  const slot = getPeerSlot(payload, id);
  const status = slot?.status ?? peerSlotStatus(payload, id);
  if (status === 'disabled' || status === 'skipped') return undefined;
  const detail = asRecord(slot?.detail);
  const nested = asRecord(detail?.[nestedKey]);
  if (nested) {
    return mergeSlotErrorFields(nested, slot);
  }
  if (detail) {
    return mergeSlotErrorFields(detail, slot);
  }
  if (slot && (status === 'error' || slot.error || slot.errorKey)) {
    return {
      ok: false,
      error: slot.error || 'failed',
      ...(slot.errorKey ? { errorKey: slot.errorKey } : {}),
      ...(slot.errorVars ? { errorVars: slot.errorVars } : {}),
    };
  }
  return undefined;
}

/** VT peer detail bag — peerSlots/presentation first (ADR-010 dual-read). */
export function resolveVtDetail(payload: PeerReadPayload): Record<string, unknown> | undefined {
  const status = peerSlotStatus(payload, 'vt');
  if (isPeerPending(payload, 'vt') || (status && status !== 'ok')) return undefined;
  return asRecord(getPeerSlot(payload, 'vt')?.detail);
}

/**
 * VT unavailable — prefer peerSlots/presentation status; flat `vtUnavailable` only when
 * no terminal/pending slot exists yet. Threat cards / reanalyze should call this instead
 * of reading `payload.vtUnavailable` alone.
 */
export function isVtUnavailable(payload: PeerReadPayload): boolean {
  const status = peerSlotStatus(payload, 'vt');
  if (status === 'disabled') {
    return true;
  }
  // Live slot wins over a stale flat flag (history reopen / dual-truth).
  if (
    status === 'ok' ||
    status === 'error' ||
    status === 'skipped' ||
    status === 'pending'
  ) {
    return false;
  }
  return payload?.vtUnavailable === true;
}

/**
 * VT UI field — prefer peerSlots/presentation detail[key], else flat payload[key].
 * Used for details/hero/rel/permalink/etc. after hydrate stopped spreading VT flat bags.
 */
export function resolveVtUiField<T = unknown>(
  payload: PeerReadPayload,
  key: string,
): T | undefined {
  const status = peerSlotStatus(payload, 'vt');
  if (isPeerPending(payload, 'vt') || (status && status !== 'ok')) return undefined;
  const detail = resolveVtDetail(payload);
  if (detail && detail[key] !== undefined && detail[key] !== null) {
    return detail[key] as T;
  }
  // Successful history stubs keep richer fields flat; failed/pending peers never use them.
  const flat = payload as (PeerReadPayload & Record<string, unknown>) | null | undefined;
  const fromFlat = flat?.[key];
  if (fromFlat !== undefined && fromFlat !== null) {
    return fromFlat as T;
  }
  return undefined;
}

/** VT IoC detail rows for the popup "Details" collapsible. */
export function resolveVtDetails(
  payload: PeerReadPayload,
): Array<{ id: string; value: string }> | undefined {
  const rows = resolveVtUiField<unknown>(payload, 'details');
  return Array.isArray(rows) ? (rows as Array<{ id: string; value: string }>) : undefined;
}

/** VT engine stats — slot/presentation detail.stats first, flat stats fallback. */
export function resolveVtStats(
  payload: PeerReadPayload,
): Record<string, number | undefined> | undefined {
  const fromDetail = resolveVtUiField<unknown>(payload, 'stats');
  if (fromDetail && typeof fromDetail === 'object') {
    return fromDetail as Record<string, number | undefined>;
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
    const status = peerSlotStatus(payload, 'vt');
    return !!(
      resolveVtStats(payload) ||
      resolveVtUiField(payload, 'vtNotFound') === true ||
      isVtUnavailable(payload) ||
      status === 'ok' ||
      status === 'error' ||
      status === 'pending'
    );
  }
  const slot = getPeerSlot(payload, id);
  return slot?.detail != null || slot?.status === 'ok' || slot?.status === 'error';
}
