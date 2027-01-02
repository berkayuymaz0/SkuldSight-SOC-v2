// Chrome-free ScanPresentation wire tipi — UI/content `services/` import etmez.

import type { PeerSignals } from '@/shared/integrations/peer-data';
import { usomThreatFromLookup } from '@/shared/feeds/usom-address';
import { resolveUsomDetail, resolveVtStats } from './peer-slot-read';
import { aggregateThreatFromPeers } from './aggregate-threat';
import { vtThreatFromStats } from '@/shared/threat-level';

export type ScanPresentationCardStatus =
  | 'ok'
  | 'error'
  | 'skipped'
  | 'disabled'
  | 'pending';

export interface ScanPresentationCardView {
  id: string;
  /** Prefer ScanPresentationCardStatus; string kept for hydrate/merge wire. */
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
  status?: ScanPresentationCardStatus | string;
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

function usomCardNeedsSignalRepair(card: ScanPresentationCardView): boolean {
  if (card.id !== 'usom' || card.status !== 'ok') return false;
  const usom = resolveUsomDetail({ presentation: { cards: [card] } });
  if (usom?.ok !== true || typeof usom.listed !== 'boolean') return false;
  return card.signals?.threatLevel !== usomThreatFromLookup(usom);
}

/**
 * True when presentation.cards exist but runtime peerSlots / flat bags are missing or stale.
 * Live SW payloads with matching peerSlots skip sync; history reopen still syncs explicitly.
 */
export function needsPresentationSync(payload: Record<string, unknown>): boolean {
  const presentation = payload.presentation as ScanPresentationView | null | undefined;
  if (!presentation?.cards?.length) {
    return false;
  }
  if (
    payload.abuseipdb != null ||
    payload.usom != null ||
    payload.vtUnavailable != null ||
    payload.threatLevelAbuse != null ||
    payload.threatLevelUsom != null ||
    payload.threatLevelVt != null
  ) {
    return true;
  }
  if (presentation.cards.some(usomCardNeedsSignalRepair)) {
    return true;
  }
  const slots = payload.peerSlots;
  if (!slots || typeof slots !== 'object') {
    return true;
  }
  const slotKeys = Object.keys(slots as Record<string, unknown>);
  if (slotKeys.length !== presentation.cards.length) {
    return true;
  }
  const slotSet = new Set(slotKeys);
  return presentation.cards.some((card) => !slotSet.has(card.id));
}

/**
 * presentation.cards → peerSlots (+ meta). Flat peer bags are not written —
 * UI reads via peer-slot-read. Prefer this name over the legacy alias.
 */
export function syncPresentationToRuntimePayload(
  payload: Record<string, unknown>,
  presentation: ScanPresentationView | null | undefined,
): void {
  if (!presentation?.cards?.length) {
    return;
  }

  // Older retained USOM cards may say "clean" even for listed/high-criticality
  // rows. Correct the view and aggregate without rewriting stored history.
  const previousCards = presentation.cards;
  const cards = previousCards.map(card => {
    if (card.id !== 'usom' || card.status !== 'ok') return card;
    const usom = resolveUsomDetail({ presentation: { cards: [card] } });
    if (usom?.ok !== true || typeof usom.listed !== 'boolean') return card;
    const threatLevel = usomThreatFromLookup(usom);
    if (card.signals?.threatLevel === threatLevel) return card;
    return { ...card, signals: { ...card.signals, listed: usom.listed, threatLevel } };
  });
  if (cards.some((card, index) => card !== previousCards[index])) {
    const aggregateCards = cards.map(card => {
      if (card.id !== 'vt' || card.status !== 'ok' || card.signals?.threatLevel) return card;
      // Slim historical VT cards may retain stats without a separate signal.
      const stats = resolveVtStats({ presentation: { cards: [card] } });
      return { ...card, signals: { ...card.signals, threatLevel: vtThreatFromStats(stats) } };
    });
    presentation = { ...presentation, cards,
      aggregateThreat: aggregateThreatFromPeers(presentation.iocKind, aggregateCards) || 'unknown' };
  }
  payload.presentation = presentation;
  payload.threatLevel = presentation.aggregateThreat || 'unknown';
  if (presentation.error) {
    payload.error = presentation.error;
  }
  if (presentation.errorKey) {
    payload.errorKey = presentation.errorKey;
  }
  if (presentation.errorVars) {
    payload.errorVars = presentation.errorVars;
  }

  // Drop stale flat peer bags / threat levels so pending cards cannot resolve to a prior timeout/error.
  delete payload.abuseipdb;
  delete payload.usom;
  delete payload.vtUnavailable;
  delete payload.threatLevelAbuse;
  delete payload.threatLevelUsom;
  delete payload.threatLevelVt;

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

/** @deprecated Prefer syncPresentationToRuntimePayload — name kept for history/compat call sites. */
export const applyPresentationToFlatPayload = syncPresentationToRuntimePayload;
