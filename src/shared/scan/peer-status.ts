// Shared peer slot status / pending helpers (Chrome-free).

/** Terminal + in-flight peer slot statuses used across presentation / UI. */
export type PeerSlotStatus = 'ok' | 'error' | 'disabled' | 'skipped' | 'pending';

export type PeerSlotLike = {
  /** Prefer PeerSlotStatus; string kept for wire/legacy dual-read. */
  status?: PeerSlotStatus | string;
  signals?: unknown;
  detail?: unknown;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
};

export type PeerSlotsBag = Record<string, PeerSlotLike | undefined> | null | undefined;

/** Read status from peerSlots, falling back to presentation.cards (ADR-010 wire). */
export function peerSlotStatus(
  payload: {
    peerSlots?: PeerSlotsBag;
    presentation?: { cards?: Array<{ id: string; status?: PeerSlotStatus | string }> } | null;
  } | null | undefined,
  id: string,
): PeerSlotStatus | string | undefined {
  const slot = payload?.peerSlots?.[id];
  if (slot && typeof slot === 'object' && slot.status) {
    return slot.status;
  }
  const card = payload?.presentation?.cards?.find((c) => c.id === id);
  return card?.status;
}

const TERMINAL_PEER_STATUSES = new Set(['ok', 'error', 'disabled', 'skipped']);

/** A finished status beats a leftover entry in `pendingPeers` (e.g. VT still enriching). */
export function isTerminalPeerStatus(status: string | undefined): boolean {
  return status != null && TERMINAL_PEER_STATUSES.has(status);
}

export function isPeerPending(
  payload: {
    peerSlots?: PeerSlotsBag;
    pendingPeers?: string[];
    asyncPeersPending?: boolean;
    presentation?: { cards?: Array<{ id: string; status?: PeerSlotStatus | string }> } | null;
  } | null | undefined,
  id: string,
): boolean {
  const status = peerSlotStatus(payload, id);
  // Terminal slot/card wins — do not re-pending a finished peer under the global flag
  // (e.g. Abuse ok while only USOM remains in Phase B).
  if (isTerminalPeerStatus(status)) {
    return false;
  }
  if (status === 'pending') {
    return true;
  }
  if (Array.isArray(payload?.pendingPeers) && payload.pendingPeers.includes(id)) {
    return true;
  }
  // Legacy: global async flag only when this peer has no resolved status yet.
  if (payload?.asyncPeersPending === true && (id === 'usom' || id === 'abuse')) {
    return true;
  }
  return false;
}

/**
 * True while the scan stream is incomplete: any peer in `pendingPeers`, or any pending
 * slot/card. Unlike isPeerPending, a peer that already shows an early verdict (VT still
 * enriching) counts, otherwise the client would close the port and drop its final result.
 */
export function hasAnyPendingPeer(
  payload: {
    peerSlots?: PeerSlotsBag;
    pendingPeers?: string[];
    asyncPeersPending?: boolean;
    presentation?: { cards?: Array<{ id: string; status?: PeerSlotStatus | string }> } | null;
  } | null | undefined,
): boolean {
  if (!payload) {
    return false;
  }
  if (Array.isArray(payload.pendingPeers) && payload.pendingPeers.some(Boolean)) {
    return true;
  }
  const ids = new Set<string>();
  const slots = payload.peerSlots;
  if (slots) {
    for (const id of Object.keys(slots)) {
      ids.add(id);
    }
  }
  const cards = payload.presentation?.cards;
  if (cards) {
    for (const c of cards) {
      ids.add(c.id);
    }
  }
  // Legacy USOM/Abuse flag when no slot/card ids are known yet.
  if (ids.size === 0 && payload.asyncPeersPending === true) {
    return true;
  }
  for (const id of ids) {
    if (isPeerPending(payload, id)) {
      return true;
    }
  }
  return false;
}
