// Emit peer error line for copy summary.

import type { TranslateFn } from './fields';
import { peerDisplayName } from './threat-labels';

export type PeerErrorReason = {
  errorKey?: string;
  errorVars?: Record<string, string | number>;
};

/** "Peer: error", with the reason when the provider reported a translatable one. */
export function peerErrorLine(peerId: string, t: TranslateFn, slot?: PeerErrorReason | null): string {
  const peer = peerDisplayName(peerId);
  const reason = slot?.errorKey ? t(slot.errorKey, slot.errorVars) : '';
  return reason && reason !== slot?.errorKey
    ? t('summaryPeerErrorReason', { peer, reason: reason.slice(0, 240) })
    : t('summaryPeerError', { peer });
}
