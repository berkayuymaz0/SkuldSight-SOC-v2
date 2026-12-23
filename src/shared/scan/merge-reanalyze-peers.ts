// VT reanalyze dönüşünde önceki VT dışı peer'ları korur.

import type { ScanPresentationCardView, ScanPresentationView } from '@/shared/scan/presentation';

import { aggregateThreatFromPeers } from './aggregate-threat';

const VT_PEER_ID = 'vt';

/**
 * Önceki payload’daki VT dışı peer kartları/slotları korunur ve karar, taramayla aynı
 * kuralla (`aggregateThreatFromPeers`) yeniden hesaplanır. Başarısız bir yenileme sağlam
 * bir kartın yerini almaz.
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
  const usableBefore = new Set(prevCards.filter((c) => c.status === 'ok').map((c) => c.id));
  const refreshed = Array.isArray(nextPresentation?.cards) ? nextPresentation!.cards : [];
  if (refreshed.some((c) => c.id === VT_PEER_ID && c.status !== 'ok') && usableBefore.has(VT_PEER_ID)) {
    return previous;
  }
  const nextCards = refreshed.filter((c) => c.status === 'ok' || !usableBefore.has(c.id));
  const nextIds = new Set(nextCards.map((c) => c.id));
  const restoreLegacyUsom = !nextIds.has('usom') && !prevCards.some((c) => c.id === 'usom');
  const restoreLegacyAbuse = !nextIds.has('abuse') && !prevCards.some((c) => c.id === 'abuse');

  const preservedCards: ScanPresentationCardView[] = prevCards.filter(
    (c) => c.id !== VT_PEER_ID && !nextIds.has(c.id),
  );
  const preservedIds = new Set(preservedCards.map((c) => c.id));

  const prevSlots = (previous.peerSlots || {}) as Record<string, unknown>;
  const nextSlots: Record<string, unknown> = {
    ...((next.peerSlots || {}) as Record<string, unknown>),
  };
  for (const card of [...nextCards, ...preservedCards]) {
    nextSlots[card.id] = { ...card };
  }
  // Slot-only peers (no presentation card) must become cards — hydrate rebuilds slots from cards.
  for (const [id, slot] of Object.entries(prevSlots)) {
    if (id === VT_PEER_ID) continue;
    if (nextIds.has(id) || preservedIds.has(id)) continue;
    if (slot == null || typeof slot !== 'object') continue;
    const s = slot as Record<string, unknown>;
    const synthesized: ScanPresentationCardView = {
      id,
      status: typeof s.status === 'string' ? s.status : 'ok',
      detail: s.detail ?? null,
      ...(s.signals && typeof s.signals === 'object'
        ? { signals: s.signals as ScanPresentationCardView['signals'] }
        : {}),
      ...(typeof s.error === 'string' ? { error: s.error } : {}),
      ...(typeof s.errorKey === 'string' ? { errorKey: s.errorKey } : {}),
      ...(s.errorVars && typeof s.errorVars === 'object'
        ? { errorVars: s.errorVars as ScanPresentationCardView['errorVars'] }
        : {}),
    };
    preservedCards.push(synthesized);
    preservedIds.add(id);
    nextSlots[id] = { ...synthesized };
  }
  for (const [id, slot] of Object.entries(prevSlots)) {
    if (id === VT_PEER_ID) continue;
    if (nextSlots[id] == null) {
      nextSlots[id] = slot;
    }
  }

  const out: Record<string, unknown> = { ...next };

  if (restoreLegacyUsom && previous.usom != null && out.usom == null) {
    out.usom = previous.usom;
  }
  if (restoreLegacyAbuse && previous.abuseipdb != null && out.abuseipdb == null) {
    out.abuseipdb = previous.abuseipdb;
  }
  if (restoreLegacyUsom && previous.threatLevelUsom && !out.threatLevelUsom) {
    out.threatLevelUsom = previous.threatLevelUsom;
  }
  if (restoreLegacyAbuse && previous.threatLevelAbuse && !out.threatLevelAbuse) {
    out.threatLevelAbuse = previous.threatLevelAbuse;
  }

  if (!nextCards.length && !preservedCards.length) {
    return out as T;
  }

  const mergedCards = [...nextCards, ...preservedCards];
  // Legacy flat verdicts have no card of their own but still count as evidence.
  const legacy = [
    restoreLegacyUsom ? { id: 'usom', level: previous.threatLevelUsom } : null,
    restoreLegacyAbuse ? { id: 'abuse', level: previous.threatLevelAbuse } : null,
  ].flatMap((row) =>
    row && isThreatLevel(row.level) ? [{ id: row.id, status: 'ok', signals: { threatLevel: row.level } }] : [],
  );
  const iocKind = String(nextPresentation?.iocKind ?? next.iocKind ?? previous.iocKind ?? '');
  const aggregate = aggregateThreatFromPeers(iocKind, [...mergedCards, ...legacy]) || 'unknown';

  const presentation: ScanPresentationView = {
    ioc: String(nextPresentation?.ioc ?? next.ioc ?? previous.ioc ?? ''),
    iocKind,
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

function isThreatLevel(value: unknown): value is 'clean' | 'suspicious' | 'malicious' {
  return value === 'clean' || value === 'suspicious' || value === 'malicious';
}
