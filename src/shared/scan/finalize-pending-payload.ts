// Terminalize stuck pending peer state after Phase B timeout / unexpected disconnect.

import type { PeerSlotLike } from '@/shared/scan/peer-slot-read';

const DEFAULT_TIMEOUT_ERROR_KEY = 'errorPeerTimeout';

export type PendingFinalizableCard = {
  id: string;
  status?: string;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
};

export type PendingFinalizablePayload = {
  pendingPeers?: string[];
  asyncPeersPending?: boolean;
  peerSlots?: Record<string, PeerSlotLike | undefined> | null;
  presentation?: { cards?: PendingFinalizableCard[] } | null;
};

function demotePendingCard(
  card: PendingFinalizableCard,
  errorKey: string,
): PendingFinalizableCard {
  if (card.status !== 'pending') {
    return card;
  }
  return {
    ...card,
    status: 'error',
    error: card.error || 'Peer lookup timed out',
    errorKey: card.errorKey || errorKey,
  };
}

function demotePendingSlot(
  slot: PeerSlotLike | undefined,
  errorKey: string,
): PeerSlotLike {
  if (!slot || slot.status !== 'pending') {
    return slot ?? { status: 'error', errorKey };
  }
  return {
    ...slot,
    status: 'error',
    error: slot.error || 'Peer lookup timed out',
    errorKey: slot.errorKey || errorKey,
  };
}

function skipPendingCard(card: PendingFinalizableCard): PendingFinalizableCard {
  if (card.status !== 'pending') {
    return card;
  }
  return {
    ...card,
    status: 'skipped',
    error: undefined,
    errorKey: undefined,
    errorVars: undefined,
  };
}

function skipPendingSlot(slot: PeerSlotLike | undefined): PeerSlotLike {
  if (!slot || slot.status !== 'pending') {
    return slot ?? { status: 'skipped' };
  }
  return {
    ...slot,
    status: 'skipped',
    error: undefined,
    errorKey: undefined,
    errorVars: undefined,
  };
}

/**
 * Clear pending flags and demote pending peerSlots/cards to error so UI
 * does not spin forever after Phase B timeout or port disconnect.
 */
export function finalizePendingScanPayload<T extends PendingFinalizablePayload>(
  payload: T,
  opts?: { errorKey?: string },
): T {
  const errorKey = opts?.errorKey ?? DEFAULT_TIMEOUT_ERROR_KEY;
  const pendingIds = new Set(
    Array.isArray(payload.pendingPeers) ? payload.pendingPeers.filter(Boolean) : [],
  );

  const peerSlots = payload.peerSlots ? { ...payload.peerSlots } : undefined;
  if (peerSlots) {
    for (const id of Object.keys(peerSlots)) {
      const slot = peerSlots[id];
      if (slot?.status === 'pending' || pendingIds.has(id)) {
        peerSlots[id] = demotePendingSlot(
          slot?.status === 'pending' ? slot : { ...slot, status: 'pending' },
          errorKey,
        );
      }
    }
    for (const id of pendingIds) {
      if (!peerSlots[id]) {
        peerSlots[id] = { status: 'error', error: 'Peer lookup timed out', errorKey };
      }
    }
  }

  let presentation = payload.presentation;
  if (presentation) {
    const cards = Array.isArray(presentation.cards) ? [...presentation.cards] : [];
    const cardIds = new Set(cards.map((c) => c.id));
    for (const id of pendingIds) {
      if (!cardIds.has(id)) {
        cards.push({ id, status: 'pending' });
        cardIds.add(id);
      }
    }
    presentation = {
      ...presentation,
      cards: cards.map((c) =>
        pendingIds.has(c.id) || c.status === 'pending'
          ? demotePendingCard(
              c.status === 'pending' ? c : { ...c, status: 'pending' },
              errorKey,
            )
          : c,
      ),
    };
  }

  return {
    ...payload,
    pendingPeers: [],
    asyncPeersPending: false,
    ...(peerSlots ? { peerSlots } : {}),
    ...(presentation ? { presentation } : {}),
  };
}

/**
 * User cancel: clear pending flags and demote pending peers to skipped (not error).
 */
export function finalizePendingOnUserCancel<T extends PendingFinalizablePayload>(payload: T): T {
  const pendingIds = new Set(
    Array.isArray(payload.pendingPeers) ? payload.pendingPeers.filter(Boolean) : [],
  );

  const peerSlots = payload.peerSlots ? { ...payload.peerSlots } : undefined;
  if (peerSlots) {
    for (const id of Object.keys(peerSlots)) {
      const slot = peerSlots[id];
      if (slot?.status === 'pending' || pendingIds.has(id)) {
        peerSlots[id] = skipPendingSlot(
          slot?.status === 'pending' ? slot : { ...slot, status: 'pending' },
        );
      }
    }
    for (const id of pendingIds) {
      if (!peerSlots[id]) {
        peerSlots[id] = { status: 'skipped' };
      }
    }
  }

  let presentation = payload.presentation;
  if (presentation) {
    const cards = Array.isArray(presentation.cards) ? [...presentation.cards] : [];
    const cardIds = new Set(cards.map((c) => c.id));
    for (const id of pendingIds) {
      if (!cardIds.has(id)) {
        cards.push({ id, status: 'pending' });
        cardIds.add(id);
      }
    }
    presentation = {
      ...presentation,
      cards: cards.map((c) =>
        pendingIds.has(c.id) || c.status === 'pending'
          ? skipPendingCard(c.status === 'pending' ? c : { ...c, status: 'pending' })
          : c,
      ),
    };
  }

  return {
    ...payload,
    pendingPeers: [],
    asyncPeersPending: false,
    ...(peerSlots ? { peerSlots } : {}),
    ...(presentation ? { presentation } : {}),
  };
}
