// Chrome-free ScanPresentation wire tipi — UI/content `services/` import etmez.

import type { PeerSignals } from '@/shared/integrations/peer-data';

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
  errorVars?: Record<string, string | number>;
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
  errorVars?: Record<string, string | number>;
}

/** Peer kart görünürlüğü — disabled/skipped gizle; veri / pending / ok|error göster. */
export function shouldShowPeerCard(opts: {
  status?: string;
  hasData?: boolean;
  /** @deprecated Prefer isPendingPeer — global flag only for legacy USOM-only callers. */
  asyncPeersPending?: boolean;
  /** Bu peer hâlâ bekleniyor (per-peer streaming). */
  isPendingPeer?: boolean;
}): boolean {
  if (opts.status === 'disabled' || opts.status === 'skipped') {
    return false;
  }
  if (opts.hasData) {
    return true;
  }
  if (opts.isPendingPeer === true || opts.status === 'pending') {
    return true;
  }
  if (opts.status === 'ok' || opts.status === 'error') {
    return true;
  }
  return false;
}

/** presentation.cards → peerSlots (+ meta). Flat peer bags are not written here — UI reads via peer-slot-read. */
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
  if (presentation.errorVars) {
    payload.errorVars = presentation.errorVars;
  }

  // Drop stale flat peer bags so pending cards cannot resolve to a prior timeout/error.
  delete payload.abuseipdb;
  delete payload.usom;
  delete payload.vtUnavailable;

  // Rebuild slots from cards only — do not merge leftover statuses from a previous render.
  const peerSlots: Record<string, unknown> = {};

  for (const card of presentation.cards) {
    peerSlots[card.id] = {
      status: card.status,
      signals: card.signals,
      detail: card.detail,
      error: card.error,
      errorKey: card.errorKey,
      ...(card.errorVars ? { errorVars: card.errorVars } : {}),
    };
  }

  payload.peerSlots = peerSlots;
}
