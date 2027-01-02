// Kısmi yenileme (tek peer / VT yeniden analizi) sonucunu kayıtlı sonuca işler.

import { buildRecentHistoryItem, trimPayloadForHistory } from '@/shared/scan/history-trim';
import type { RecentHistoryItem, ScanPayload, ThreatLevel, VtStats } from '@/shared/scan/legacy-payload';
import type { ScanPresentationCardView, ScanPresentationView } from '@/shared/scan/presentation';
import { vtThreatFromStats } from '@/shared/threat-level';

import { aggregateThreatFromPeers } from './aggregate-threat';

type StoredPayload = ScanPayload & { presentation?: ScanPresentationView };

/** Refreshed cards replace their predecessors; a failed refresh never replaces a usable result. */
export function mergeRefreshedCards(
  previous: readonly ScanPresentationCardView[],
  refreshed: readonly ScanPresentationCardView[],
): ScanPresentationCardView[] {
  const byId = new Map(previous.map((card) => [card.id, card]));
  for (const card of refreshed) {
    if (card.status !== 'ok' && byId.get(card.id)?.status === 'ok') continue;
    byId.set(card.id, card);
  }
  return [...byId.values()];
}

function mergePresentation(
  previous: ScanPresentationView,
  refreshed: readonly ScanPresentationCardView[],
  previousStats?: VtStats,
): ScanPresentationView {
  const { error: _error, errorKey: _errorKey, errorVars: _errorVars, ...rest } = previous;
  const cards = mergeRefreshedCards(previous.cards, refreshed);
  // Slim historical VT cards may keep their stats outside the card.
  const graded = cards.map((card) =>
    card.id === 'vt' && card.status === 'ok' && !card.signals?.threatLevel && previousStats
      ? { ...card, signals: { ...card.signals, threatLevel: vtThreatFromStats(previousStats) } }
      : card,
  );
  return {
    ...rest,
    ok: true,
    cards,
    aggregateThreat: aggregateThreatFromPeers(previous.iocKind, graded) || 'unknown',
  };
}

function hasVt(result: StoredPayload): boolean {
  return result.presentation?.cards.some((card) => card.id === 'vt' && card.status === 'ok') === true;
}

/**
 * Recent-history row with the refreshed peers applied; `ts` stays that of the
 * original scan. Null when there is nothing to apply (failed refresh, or a
 * legacy row without per-peer cards, whose verdict cannot be recomputed).
 */
export function refreshRecentItem(old: RecentHistoryItem, result: StoredPayload): RecentHistoryItem | null {
  const fresh = buildRecentHistoryItem(result);
  if (!old.presentation?.cards?.length || !fresh?.presentation) return null;
  const presentation = mergePresentation(old.presentation, fresh.presentation.cards, old.stats);
  // Rich VT fields live flat on the row, so a VT refresh replaces all of them.
  const base = hasVt(result) ? fresh : old;
  return {
    ...base,
    ts: old.ts,
    ioc: old.ioc,
    kind: old.kind,
    threatLevel: presentation.aggregateThreat as ThreatLevel,
    presentation,
  };
}

/** Same for the "last result" slot shown when the popup / side panel reopens. */
export function refreshStoredPayload(old: StoredPayload, result: StoredPayload): StoredPayload | null {
  if (!old.presentation?.cards?.length || !result.ok) return null;
  const fresh = trimPayloadForHistory(result) as StoredPayload | null | undefined;
  if (!fresh?.presentation) return null;
  const presentation = mergePresentation(old.presentation, fresh.presentation.cards, old.stats);
  const base: StoredPayload = { ...(hasVt(result) ? fresh : old) };
  delete base.error;
  delete base.errorKey;
  delete base.errorVars;
  // Rebuilt from the cards on render; a stale copy would win over them.
  delete (base as { peerSlots?: unknown }).peerSlots;
  return {
    ...base,
    ok: true,
    ioc: old.ioc,
    iocKind: old.iocKind,
    threatLevel: presentation.aggregateThreat as ThreatLevel,
    presentation,
  };
}
