// ScanResult → UI presentation (hero, aggregate threat, peer cards).

import { aggregateThreatFromPeers } from '@/shared/scan/aggregate-threat';
import { catalogEntriesForResultCards } from '@/shared/integrations/catalog';
import { unwrapPeerData, type PeerSignals } from '@/shared/integrations/peer-data';
import type {
  ScanPresentationCardView,
  ScanPresentationView,
} from '@/shared/scan/presentation';
import type { ScanPayload, VtStats } from './payload';
import { toLegacyScanPayload } from './payload';
import { wireCustomVerdict } from './presets-runtime';
import type {
  IntegrationLookupResult,
  IntegrationLookupStatus,
  ScanResult,
} from './result';

export type ScanPresentationCard = ScanPresentationCardView;

export interface ScanPresentation extends ScanPresentationView {
  /**
   * Flat fields for history/CSV/LEGACY_FLAT_BRIDGE (services only).
   * Materialized only when `includeLegacy: true` — wire path stays lazy by default.
   */
  legacy?: ScanPayload;
  byIntegration: Record<string, IntegrationLookupResult>;
}

const EMPTY_VT_STATS: VtStats = {
  malicious: 0,
  suspicious: 0,
  undetected: 0,
  harmless: 0,
  timeout: 0,
  failure: 0,
  confirmedTimeout: 0,
  typeUnsupported: 0,
};

/** Peer signal'larından aggregate threat (en yüksek seviye; eksik kapsamda temiz → unknown). */
export function composeAggregateThreat(
  result: ScanResult,
  pendingPeerIds: readonly string[] = [],
): string | undefined {
  const signalRows: Array<{ id: string; status: string; errorKey?: string; signals?: PeerSignals }> = [];
  for (const [id, row] of Object.entries(result.byIntegration)) {
    signalRows.push({
      id,
      status: row.status,
      errorKey: row.errorKey,
      signals: unwrapPeerData(row.data).signals,
    });
  }
  for (const id of pendingPeerIds) {
    if (!(id in result.byIntegration)) {
      signalRows.push({ id, status: 'pending' });
    }
  }

  return aggregateThreatFromPeers(result.iocKind, signalRows);
}

function cardFromLookup(id: string, row: IntegrationLookupResult): ScanPresentationCard {
  const { signals, detail } = unwrapPeerData(row.data);
  return {
    id,
    status: row.status as IntegrationLookupStatus,
    signals,
    detail,
    error: row.error,
    errorKey: row.errorKey,
    ...(row.errorVars ? { errorVars: row.errorVars } : {}),
  };
}

export type ComposePresentationOpts = {
  pendingPeerIds?: string[];
  /**
   * When true, materialize `legacy` via `toLegacyScanPayload` (+ Heimdall stub).
   * Default false — presentation wire path must not always pay for full flat bags.
   * Pass true for history/CSV adapters and `LEGACY_FLAT_BRIDGE`.
   */
  includeLegacy?: boolean;
};

/**
 * Canonical ScanResult → presentation view-model.
 * `pendingPeerIds`: henüz bitmemiş peer'lar için status=pending kartları ekler.
 * `includeLegacy`: opt-in flat bag for history/CSV/bridge (default false).
 */
export function composePresentation(
  result: ScanResult,
  opts?: ComposePresentationOpts,
): ScanPresentation {
  const aggregateThreat = composeAggregateThreat(result, opts?.pendingPeerIds);
  const includeLegacy = opts?.includeLegacy === true;

  let legacy: ScanPayload | undefined;
  if (includeLegacy) {
    legacy = toLegacyScanPayload(result);
    if (aggregateThreat) {
      legacy.threatLevel = aggregateThreat as ScanPayload['threatLevel'];
    }
    const stats = legacy.stats ?? EMPTY_VT_STATS;
    wireCustomVerdict(legacy, stats, null, null, false);
  }

  const cards: ScanPresentationCard[] = [];
  const seen = new Set<string>();
  for (const entry of catalogEntriesForResultCards()) {
    const row = result.byIntegration[entry.id];
    if (!row) {
      continue;
    }
    cards.push(cardFromLookup(entry.id, row));
    seen.add(entry.id);
  }
  for (const [id, row] of Object.entries(result.byIntegration)) {
    if (seen.has(id)) {
      continue;
    }
    cards.push(cardFromLookup(id, row));
    seen.add(id);
  }

  const pending = opts?.pendingPeerIds ?? [];
  for (const id of pending) {
    if (seen.has(id)) {
      continue;
    }
    const entry = catalogEntriesForResultCards().find((e) => e.id === id);
    if (entry && !(entry.capabilities.iocKinds as string[]).includes(result.iocKind)) {
      continue;
    }
    cards.push({
      id,
      status: 'pending',
      detail: null,
    });
    seen.add(id);
  }

  // Catalog sırasını koru: pending kartları catalog sırasına göre yeniden diz
  if (pending.length > 0) {
    const byId = new Map(cards.map((c) => [c.id, c]));
    const ordered: ScanPresentationCard[] = [];
    for (const entry of catalogEntriesForResultCards()) {
      const card = byId.get(entry.id);
      if (card) {
        ordered.push(card);
        byId.delete(entry.id);
      }
    }
    for (const card of byId.values()) {
      ordered.push(card);
    }
    cards.length = 0;
    cards.push(...ordered);
  }

  return {
    ioc: result.ioc,
    iocKind: result.iocKind,
    ok: result.ok,
    aggregateThreat,
    ...(legacy ? { legacy } : {}),
    cards,
    byIntegration: result.byIntegration,
    error: result.error,
    errorKey: result.errorKey,
    ...(result.errorVars ? { errorVars: result.errorVars } : {}),
  };
}
