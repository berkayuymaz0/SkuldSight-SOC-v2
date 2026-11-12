// ScanResult → UI presentation (hero, aggregate threat, peer cards).

import { combineIpThreatLevel } from '@/shared/threat-level';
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
  /** Flat fields for history/CSV (services only). */
  legacy: ScanPayload;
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

function threatRank(level: string | undefined): number {
  switch (level) {
    case 'malicious':
      return 3;
    case 'suspicious':
      return 2;
    case 'clean':
      return 1;
    default:
      return 0;
  }
}

function maxThreat(...levels: Array<string | undefined>): string | undefined {
  let best: string | undefined;
  let bestRank = -1;
  for (const level of levels) {
    const r = threatRank(level);
    if (r > bestRank) {
      bestRank = r;
      best = level;
    }
  }
  return best;
}

/** Peer signal'larından aggregate threat; IP'de skor+threat birleşimi. */
export function composeAggregateThreat(result: ScanResult): string | undefined {
  const signalRows: Array<{ id: string; status: string; signals?: PeerSignals }> = [];
  for (const [id, row] of Object.entries(result.byIntegration)) {
    signalRows.push({
      id,
      status: row.status,
      signals: unwrapPeerData(row.data).signals,
    });
  }

  const okSignals = signalRows.filter((r) => r.status === 'ok');

  // IP: skor taşıyan peer + ayrı tehdit seviyesi peer → birleşik seviye (VT+Abuse)
  if (result.iocKind === 'ip') {
    const scored = okSignals.find((r) => typeof r.signals?.score === 'number');
    const leveled = okSignals.find(
      (r) => r !== scored && typeof r.signals?.threatLevel === 'string',
    );
    if (scored?.signals?.score != null && leveled?.signals?.threatLevel) {
      const combined = combineIpThreatLevel(String(leveled.signals.threatLevel), scored.signals.score);
      // Preserve the score+level policy while respecting independent peers (e.g. abuse.ch C2 matches).
      return maxThreat(combined, ...okSignals.filter(r => r !== scored && r !== leveled).map(r => r.signals?.threatLevel));
    }
  }

  return maxThreat(...okSignals.map((r) => r.signals?.threatLevel));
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

/**
 * Canonical ScanResult → presentation view-model.
 * Popup mevcut renderer'ları için `legacy` flat payload da üretir.
 * `pendingPeerIds`: henüz bitmemiş peer'lar için status=pending kartları ekler.
 */
export function composePresentation(
  result: ScanResult,
  opts?: { pendingPeerIds?: string[] },
): ScanPresentation {
  const aggregateThreat = composeAggregateThreat(result);
  const legacy = toLegacyScanPayload(result);
  if (aggregateThreat) {
    legacy.threatLevel = aggregateThreat as ScanPayload['threatLevel'];
  }

  const stats = legacy.stats ?? EMPTY_VT_STATS;
  wireCustomVerdict(legacy, stats, null, null, false);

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
    legacy,
    cards,
    byIntegration: result.byIntegration,
    error: result.error,
    errorKey: result.errorKey,
    ...(result.errorVars ? { errorVars: result.errorVars } : {}),
  };
}
