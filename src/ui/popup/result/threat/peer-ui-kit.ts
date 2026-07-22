// UI half of ADR-013 kit — peer card renderers (DOM) live here; services kit cannot import `@/ui`.

import type { PeerCardRenderer } from './peer-registry';
import { registerPeerCardRenderer } from './peer-registry';

/** Register one or more peer card renderers (idempotent Map.set per id). */
export function registerPeerUiKit(renderers: readonly PeerCardRenderer[]): void {
  for (const renderer of renderers) {
    registerPeerCardRenderer(renderer);
  }
}
