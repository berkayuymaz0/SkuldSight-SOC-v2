// Peer result kart renderer registry — yeni entegrasyon HTML’e sabit kart eklemez.

import type { ScanResultPayload } from '@/ui/popup/state';

export type PeerCardRenderer = {
  id: string;
  order: number;
  shortId: string;
  applies: (payload: ScanResultPayload) => boolean;
  /** Provenance rail chip text (primary signal). */
  chipSummary: (payload: ScanResultPayload) => string;
  /** Optional threat level for chip tint. */
  chipLevel?: (payload: ScanResultPayload) => string;
  /** Whether chip counts toward corroboration (hostile signal). */
  isHostile?: (payload: ScanResultPayload) => boolean;
  render: (payload: ScanResultPayload) => void;
  syncVisibility?: (payload: ScanResultPayload) => void;
  /** Build collapsible body DOM once on mount (VT chart shell, abuse/usom blocks). */
  buildBody?: (body: HTMLElement) => void;
  /** Provider title for summary row. */
  displayTitle?: () => string;
  /** Whether this peer currently has renderable data (mount gate). */
  hasData?: (payload: ScanResultPayload) => boolean;
  /**
   * Dominant open-policy score among mounted peers (higher wins).
   * Return null when not a candidate.
   */
  dominanceScore?: (payload: ScanResultPayload) => number | null;
};

const REGISTRY = new Map<string, PeerCardRenderer>();

export function registerPeerCardRenderer(renderer: PeerCardRenderer): void {
  REGISTRY.set(renderer.id, renderer);
}

export function getPeerCardRenderer(id: string): PeerCardRenderer | undefined {
  return REGISTRY.get(id);
}

export function getRegisteredPeerRenderers(): PeerCardRenderer[] {
  return [...REGISTRY.values()].sort((a, b) => a.order - b.order);
}
