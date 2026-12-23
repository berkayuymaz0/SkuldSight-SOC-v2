// RUN_INTEGRATION_LOOKUP cevabını (PeerLookupData envelope) presentation/peerSlots alanlarına uygular.

import { unwrapPeerData } from '@/shared/integrations/peer-data';
import { hasPeerToFlat } from '@/shared/scan/peer-to-flat';
import type { ScanPresentationCardView, ScanPresentationView } from '@/shared/scan/presentation';
import { vtThreatFromStats } from '@/shared/threat-level';
import { aggregateThreatFromPeers } from '@/shared/scan/aggregate-threat';
import { resolveVtStats, type PeerSlotLike } from '@/shared/scan/peer-slot-read';
import type { RunIntegrationLookupResponse } from '@/messaging/protocol';

function upsertPresentationCard(
  payload: Record<string, unknown>,
  card: ScanPresentationCardView,
): void {
  const existing = payload.presentation as ScanPresentationView | undefined;
  const cards: ScanPresentationCardView[] = Array.isArray(existing?.cards) ? [...existing.cards]
    : Object.entries((payload.peerSlots as Record<string, PeerSlotLike> | undefined) ?? {}).map(([id, slot]) => ({
      id, status: slot.status || 'error', detail: slot.detail ?? null,
      signals: slot.signals as ScanPresentationCardView['signals'],
    }));
  // Legacy recent rows can still carry real VT data without a presentation card.
  const vtStats = resolveVtStats(payload);
  if (!existing?.cards?.length && !cards.some(peer => peer.id === 'vt') && payload.vtUnavailable !== true &&
    (vtStats != null || typeof payload.threatLevelVt === 'string')) {
    cards.push({ id: 'vt', status: 'ok', detail: null, signals: {
      threatLevel: typeof payload.threatLevelVt === 'string' ? payload.threatLevelVt : vtThreatFromStats(vtStats),
    } });
  }
  const idx = cards.findIndex((c) => c.id === card.id);
  if (idx >= 0) {
    cards[idx] = card;
  } else {
    cards.push(card);
  }
  const aggregate = aggregateThreatFromPeers(String(payload.iocKind || existing?.iocKind || ''), cards) || 'unknown';
  payload.threatLevel = aggregate;
  // Partial-success policy: one answering peer makes the scan ok and drops its scan-level error.
  const answered = card.status === 'ok';
  if (answered) {
    payload.ok = true;
    delete payload.error;
    delete payload.errorKey;
    delete payload.errorVars;
  }
  const next: ScanPresentationView = {
    ioc: String(existing?.ioc ?? payload.ioc ?? ''),
    iocKind: String(existing?.iocKind ?? payload.iocKind ?? ''),
    ok: answered || (existing?.ok !== false && payload.ok !== false),
    aggregateThreat: aggregate,
    cards,
    ...(!answered && existing?.error ? { error: existing.error } : {}),
    ...(!answered && existing?.errorKey ? { errorKey: existing.errorKey } : {}),
    ...(!answered && existing?.errorVars ? { errorVars: existing.errorVars } : {}),
  };
  payload.presentation = next;

  const slots = {
    ...((payload.peerSlots as Record<string, unknown> | undefined) ?? {}),
  };
  slots[card.id] = {
    status: card.status,
    signals: card.signals,
    detail: card.detail,
    error: card.error,
    errorKey: card.errorKey,
    ...(card.errorVars ? { errorVars: card.errorVars } : {}),
  };
  payload.peerSlots = slots;
}

/** Tek peer lookup yanıtını presentation/peerSlots üzerine yazar (flat yazılmaz — Wave 6). */
export function applyPeerLookupResponse(
  payload: Record<string, unknown>,
  res: RunIntegrationLookupResponse,
): void {
  const id = String(res.integrationId || '');
  const { signals, detail } = unwrapPeerData(res.data);

  // Legacy flat bag only for peers without PEER_TO_FLAT (presentation is canonical).
  if (!hasPeerToFlat(id)) {
    if (res.data == null) return;
    if (detail != null) payload[`${id}Detail`] = detail;
  }

  // Unified status mapping for all peers (disabled/skipped preserved; not gated on hasPeerToFlat).
  const status: ScanPresentationCardView['status'] = res.ok
    ? 'ok'
    : res.status === 'disabled' || res.status === 'skipped'
      ? res.status
      : 'error';

  upsertPresentationCard(payload, {
    id,
    status,
    ...(signals ? { signals } : {}),
    detail: detail ?? null,
    ...(res.error ? { error: res.error } : {}),
    ...(res.errorKey ? { errorKey: res.errorKey } : {}),
    ...(res.errorVars ? { errorVars: res.errorVars } : {}),
  });
}
