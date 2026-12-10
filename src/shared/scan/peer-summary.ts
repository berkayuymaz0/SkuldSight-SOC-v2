/**
 * UI-agnostic peer chip / panel summary kinds (popup + content panel).
 * Ok/empty copy stays peer-specific at the call site.
 */

import type { PeerReadPayload } from './peer-slot-read';
import { getPeerSlot, resolvePeerDetail } from './peer-slot-read';
import { isPeerPending, peerSlotStatus } from './peer-status';

export type PeerSummaryKind = 'pending' | 'error' | 'empty' | 'ok';

/** Map common peer-slot flags to a coarse summary kind (no i18n). Pending wins over error. */
export function resolvePeerSummaryKind(input: {
  status?: string | null;
  pending?: boolean;
  ok?: boolean | null;
  found?: boolean | null;
}): PeerSummaryKind {
  if (input.pending || input.status === 'pending') return 'pending';
  if (input.status === 'error' || input.ok === false) return 'error';
  if (input.found === false) return 'empty';
  if (input.found === true || input.ok === true || input.status === 'ok') return 'ok';
  return 'empty';
}

/** Payload-level kind for one peer — pending-first (streaming chip UX). */
export function resolvePeerSummaryKindForPeer(
  payload: PeerReadPayload,
  peerId: string,
): PeerSummaryKind {
  const status = peerSlotStatus(payload, peerId);
  const pending =
    status === 'pending' ||
    isPeerPending(payload, peerId) ||
    (Array.isArray(payload?.pendingPeers) && payload.pendingPeers.includes(peerId));
  if (pending) {
    return 'pending';
  }
  if (status === 'disabled' || status === 'skipped') {
    return 'empty';
  }
  if (status === 'error') {
    return 'error';
  }
  const detail = resolvePeerDetail(payload, peerId) as
    | { ok?: boolean; found?: boolean }
    | undefined;
  const slot = getPeerSlot(payload, peerId);
  const ok =
    typeof detail?.ok === 'boolean'
      ? detail.ok
      : status === 'ok'
        ? true
        : undefined;
  if (ok === false) {
    return 'error';
  }
  const found =
    typeof detail?.found === 'boolean'
      ? detail.found
      : undefined;
  return resolvePeerSummaryKind({
    status: status ?? slot?.status,
    ok,
    found,
  });
}

/** Generic pending/error i18n keys shared by popup grid + panel compact lines. */
export function genericPeerSummaryI18nKey(
  kind: PeerSummaryKind,
): 'resultProvStatusPending' | 'resultProvStatusError' | null {
  if (kind === 'pending') return 'resultProvStatusPending';
  if (kind === 'error') return 'resultProvStatusError';
  return null;
}
