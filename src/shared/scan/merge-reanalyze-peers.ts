// VT reanalyze sync-only dönüşünde önceki async peer’leri (USOM vb.) korur.

import type { ScanPresentationCardView, ScanPresentationView } from '@/shared/scan/presentation';
import { combineThreatLevels } from '@/shared/threat-level';

const VT_PEER_ID = 'vt';

/**
 * ReanalyzeScan = VT (+ sync peers). Önceki payload’daki VT dışı peer kartları/slotları
 * korunur; aggregateThreat birleşik seviyeye yükseltilir.
 */
export function mergePreservedPeersAfterVtReanalyze<T extends Record<string, unknown>>(
  previous: T | null | undefined,
  next: T,
): T {
  if (!previous) {
    return next;
  }

  const prevPresentation = previous.presentation as ScanPresentationView | undefined;
  const nextPresentation = next.presentation as ScanPresentationView | undefined;
  const prevCards = Array.isArray(prevPresentation?.cards) ? prevPresentation!.cards : [];
  const nextCards = Array.isArray(nextPresentation?.cards) ? [...nextPresentation!.cards] : [];
  const nextIds = new Set(nextCards.map((c) => c.id));

  const preservedCards = prevCards.filter((c) => c.id !== VT_PEER_ID && !nextIds.has(c.id));

  const prevSlots = (previous.peerSlots || {}) as Record<string, unknown>;
  const nextSlots: Record<string, unknown> = {
    ...((next.peerSlots || {}) as Record<string, unknown>),
  };
  for (const [id, slot] of Object.entries(prevSlots)) {
    if (id === VT_PEER_ID) continue;
    if (nextSlots[id] == null) {
      nextSlots[id] = slot;
    }
  }

  const out: Record<string, unknown> = { ...next };

  if (previous.usom != null && out.usom == null) {
    out.usom = previous.usom;
  }
  if (previous.abuseipdb != null && out.abuseipdb == null) {
    out.abuseipdb = previous.abuseipdb;
  }
  if (previous.threatLevelUsom && !out.threatLevelUsom) {
    out.threatLevelUsom = previous.threatLevelUsom;
  }
  if (previous.threatLevelAbuse && !out.threatLevelAbuse) {
    out.threatLevelAbuse = previous.threatLevelAbuse;
  }

  if (!preservedCards.length) {
    if (Object.keys(nextSlots).length) {
      out.peerSlots = nextSlots;
    }
    return out as T;
  }

  const mergedCards = [...nextCards, ...preservedCards];
  let aggregate = String(
    nextPresentation?.aggregateThreat || next.threatLevel || 'clean',
  );
  for (const card of preservedCards) {
    aggregate = combineThreatLevels(aggregate, cardThreat(card));
  }
  if (typeof previous.threatLevelUsom === 'string') {
    aggregate = combineThreatLevels(aggregate, previous.threatLevelUsom);
  }
  if (typeof previous.threatLevelAbuse === 'string') {
    aggregate = combineThreatLevels(aggregate, previous.threatLevelAbuse);
  }

  const presentation: ScanPresentationView = {
    ioc: String(nextPresentation?.ioc ?? next.ioc ?? previous.ioc ?? ''),
    iocKind: String(nextPresentation?.iocKind ?? next.iocKind ?? previous.iocKind ?? ''),
    ok: nextPresentation?.ok !== false && next.ok !== false,
    aggregateThreat: aggregate,
    cards: mergedCards,
    ...(nextPresentation?.error ? { error: nextPresentation.error } : {}),
    ...(nextPresentation?.errorKey ? { errorKey: nextPresentation.errorKey } : {}),
    ...(nextPresentation?.errorVars ? { errorVars: nextPresentation.errorVars } : {}),
  };

  out.presentation = presentation;
  out.peerSlots = nextSlots;
  out.threatLevel = aggregate;
  return out as T;
}

function cardThreat(card: ScanPresentationCardView): string | undefined {
  return card.signals?.threatLevel;
}
