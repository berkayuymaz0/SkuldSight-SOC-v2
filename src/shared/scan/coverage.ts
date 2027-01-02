// Which sources did not answer, and why. The card, the page panel and the copied summary all
// read this, so "not asked" or "not finished" never looks like "clean" on one of them.

import { cleanVerdictBlocker, isKeyExpired, PEER_STOPPED_KEY } from './aggregate-threat';
import type { PeerSlotLike, PeerSlotsBag } from './peer-status';

export interface CoverageGaps {
  /** The saved key passed its retention period, so the source was left out. */
  expired: string[];
  /** The scan was stopped before these answered. */
  stopped: string[];
  /** VirusTotal is switched off or has no key; "clean" then rests on the other sources. */
  vtNotAsked: boolean;
}

type CoveragePayload = {
  peerSlots?: PeerSlotsBag;
  presentation?: { cards?: Array<PeerSlotLike & { id: string }> } | null;
} | null | undefined;

function peerRows(payload: CoveragePayload): Array<PeerSlotLike & { id: string }> {
  const cards = payload?.presentation?.cards ?? [];
  const slots = payload?.peerSlots ?? {};
  const ids = new Set([...cards.map((card) => card.id), ...Object.keys(slots)]);
  return [...ids].map((id) => ({ ...cards.find((card) => card.id === id), ...slots[id], id }));
}

export function coverageGaps(payload: CoveragePayload): CoverageGaps {
  const gaps: CoverageGaps = { expired: [], stopped: [], vtNotAsked: false };
  for (const row of peerRows(payload)) {
    if (row.status === 'disabled' && isKeyExpired(row.errorKey)) {
      gaps.expired.push(row.id);
    } else if (row.status === 'skipped' && row.errorKey === PEER_STOPPED_KEY) {
      gaps.stopped.push(row.id);
    } else if (row.id === 'vt' && row.status === 'disabled') {
      gaps.vtNotAsked = true;
    }
  }
  return gaps;
}

/** At least one source failed; asking again may complete the result. */
export function hasFailedPeer(payload: CoveragePayload): boolean {
  return peerRows(payload).some((row) => row.status === 'error');
}

/** The scan is over, nothing hostile was found, and a missing answer rules out "clean". */
export function isIncompleteVerdict(payload: CoveragePayload): boolean {
  const blocker = cleanVerdictBlocker(
    peerRows(payload).map(({ id, status, errorKey }) => ({ id, status, errorKey })),
  );
  return blocker !== null && blocker !== 'pending';
}
