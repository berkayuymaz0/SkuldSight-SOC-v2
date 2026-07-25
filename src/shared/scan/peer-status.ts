// Shared peer slot status / pending helpers (Chrome-free).

export type PeerSlotsBag = Record<string, { status?: string } | undefined> | null | undefined;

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

/** True when any peer is still pending (flags or peerSlots / presentation cards). */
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
  if (payload.asyncPeersPending === true) {
    return true;
  }
  if (Array.isArray(payload.pendingPeers) && payload.pendingPeers.length > 0) {
    return true;
  }
  const slots = payload.peerSlots;
  if (slots) {
    for (const id of Object.keys(slots)) {
      if (slots[id]?.status === 'pending') {
        return true;
      }
    }
  }
  const cards = payload.presentation?.cards;
  if (cards?.some((c) => c.status === 'pending')) {
    return true;
  }
  return false;
}
