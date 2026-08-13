// Emit peer error line for copy summary.

import type { TranslateFn } from './fields';
import { peerDisplayName } from './threat-labels';

export function peerErrorLine(peerId: string, t: TranslateFn): string {
  return t('summaryPeerError', { peer: peerDisplayName(peerId) });
}
