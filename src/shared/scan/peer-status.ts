// Shared peer slot status / pending helpers (Chrome-free).

export type PeerSlotLike = {
  status?: string;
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
    presentation?: { cards?: Array<{ id: string; status?: string }> } | null;
  } | null | undefined,
  id: string,
): string | undefined {
  const slot = payload?.peerSlots?.[id];
  if (slot && typeof slot === 'object' && slot.status) {
    return slot.status;
  }
  const card = payload?.presentation?.cards?.find((c) => c.id === id);
  return card?.status;
}

const TERMINAL_PEER_STATUSES = new Set(['ok', 'error', 'disabled', 'skipped']);

export function isPeerPending(
  payload: {
    peerSlots?: PeerSlotsBag;
    pendingPeers?: string[];
    asyncPeersPending?: boolean;
    presentation?: { cards?: Array<{ id: string; status?: string }> } | null;
  } | null | undefined,
  id: string,
): boolean {
  const status = peerSlotStatus(payload, id);
  // Terminal slot/card wins — do not re-pending a finished peer under the global flag
  // (e.g. Abuse ok while only USOM remains in Phase B).
  if (status && TERMINAL_PEER_STATUSES.has(status)) {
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
 * True when any peer is still pending.
 * Terminal peerSlots/cards status wins over global asyncPeersPending / pendingPeers
 * (see isPeerPending).
 */
export function hasAnyPendingPeer(
  payload: {
    peerSlots?: PeerSlotsBag;
    pendingPeers?: string[];
    asyncPeersPending?: boolean;
    presentation?: { cards?: Array<{ id: string; status?: string }> } | null;
  } | null | undefined,
): boolean {
  if (!payload) {
    return false;
  }
  const ids = new Set<string>();
  if (Array.isArray(payload.pendingPeers)) {
    for (const id of payload.pendingPeers) {
      ids.add(id);
    }
  }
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
