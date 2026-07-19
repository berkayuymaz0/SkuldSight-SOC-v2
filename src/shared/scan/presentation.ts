// Chrome-free ScanPresentation wire tipi — UI/content `services/` import etmez.

import type { PeerSignals } from '@/shared/integrations/peer-data';
import { applyPeerDetailToFlat } from '@/shared/scan/peer-to-flat';

export type ScanPresentationCardStatus =
  | 'ok'
  | 'error'
  | 'skipped'
  | 'disabled'
  | 'pending';

export interface ScanPresentationCardView {
  id: string;
  status: ScanPresentationCardStatus | string;
  signals?: PeerSignals;
  detail: unknown;
  error?: string;
  errorKey?: string;
}

/** Port / popup / content sunum modeli (legacy flat ayrı). */
export interface ScanPresentationView {
  ioc: string;
  iocKind: string;
  ok: boolean;
  aggregateThreat?: string;
  cards: ScanPresentationCardView[];
  error?: string;
  errorKey?: string;
}

/** Peer kart görünürlüğü — disabled/skipped gizle; veri / pending / ok|error göster. */
export function shouldShowPeerCard(opts: {
  status?: string;
  hasData?: boolean;
  asyncPeersPending?: boolean;
}): boolean {
  if (opts.status === 'disabled' || opts.status === 'skipped') {
    return false;
  }
  if (opts.hasData) {
    return true;
  }
  if (opts.asyncPeersPending === true) {
    return true;
  }
  if (opts.status === 'ok' || opts.status === 'error' || opts.status === 'pending') {
    return true;
  }
  return false;
}

/** presentation.cards → peerSlots + flat legacy alanlar (tek hydrate sınırı). */
export function applyPresentationToFlatPayload(
  payload: Record<string, unknown>,
  presentation: ScanPresentationView | null | undefined,
): void {
  if (!presentation?.cards?.length) {
    return;
  }
  payload.presentation = presentation;
  if (presentation.aggregateThreat) {
    payload.threatLevel = presentation.aggregateThreat;
  }
  if (presentation.error) {
    payload.error = presentation.error;
  }
  if (presentation.errorKey) {
    payload.errorKey = presentation.errorKey;
  }

  const peerSlots: Record<string, unknown> = {
    ...((payload.peerSlots as Record<string, unknown>) || {}),
  };

  for (const card of presentation.cards) {
    peerSlots[card.id] = {
      status: card.status,
      signals: card.signals,
      detail: card.detail,
      error: card.error,
      errorKey: card.errorKey,
    };

    if (card.status === 'ok' || card.status === 'error') {
      applyPeerDetailToFlat(
        payload,
        card.id,
        { detail: card.detail, signals: card.signals },
        { markVtError: card.status === 'error' && card.id === 'vt' },
      );
    }
  }

  payload.peerSlots = peerSlots;
}
