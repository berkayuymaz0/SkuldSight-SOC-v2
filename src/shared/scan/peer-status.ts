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

export function isPeerPending(
  payload: {
    peerSlots?: PeerSlotsBag;
    pendingPeers?: string[];
    asyncPeersPending?: boolean;
    presentation?: { cards?: Array<{ id: string; status?: string }> } | null;
  } | null | undefined,
  id: string,
): boolean {
  if (peerSlotStatus(payload, id) === 'pending') {
    return true;
  }
  if (Array.isArray(payload?.pendingPeers) && payload.pendingPeers.includes(id)) {
    return true;
  }
  // Legacy: global async flag used for async-timed peers (e.g. usom) before per-peer pending
  if (payload?.asyncPeersPending === true && id === 'usom') {
    return true;
  }
  return false;
}
