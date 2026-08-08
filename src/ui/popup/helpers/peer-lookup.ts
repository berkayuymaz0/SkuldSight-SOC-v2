// RUN_INTEGRATION_LOOKUP cevabını (PeerLookupData envelope) legacy + presentation alanlarına uygular.

import { unwrapPeerData } from '@/shared/integrations/peer-data';
import { applyPeerDetailToFlat, hasPeerToFlat } from '@/shared/scan/peer-to-flat';
import type { ScanPresentationCardView, ScanPresentationView } from '@/shared/scan/presentation';
import { combineIpThreatLevel } from '@/shared/threat-level';
import type { RunIntegrationLookupResponse } from '@/messaging/protocol';

function upsertPresentationCard(
  payload: Record<string, unknown>,
  card: ScanPresentationCardView,
): void {
  const existing = payload.presentation as ScanPresentationView | undefined;
  const cards = Array.isArray(existing?.cards) ? [...existing.cards] : [];
  const idx = cards.findIndex((c) => c.id === card.id);
  if (idx >= 0) {
    cards[idx] = { ...cards[idx], ...card };
  } else {
    cards.push(card);
  }
  const next: ScanPresentationView = {
    ioc: String(existing?.ioc ?? payload.ioc ?? ''),
    iocKind: String(existing?.iocKind ?? payload.iocKind ?? ''),
    ok: existing?.ok !== false && payload.ok !== false,
    ...(existing?.aggregateThreat || payload.threatLevel
      ? { aggregateThreat: String(existing?.aggregateThreat ?? payload.threatLevel) }
      : {}),
    cards,
    ...(existing?.error ? { error: existing.error } : {}),
    ...(existing?.errorKey ? { errorKey: existing.errorKey } : {}),
    ...(existing?.errorVars ? { errorVars: existing.errorVars } : {}),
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

/** Tek peer lookup yanıtını flat ScanResultPayload + presentation/peerSlots üzerine yazar. */
export function applyPeerLookupResponse(
  payload: Record<string, unknown>,
  res: RunIntegrationLookupResponse,
): void {
  const id = String(res.integrationId || '');
  const { signals, detail } = unwrapPeerData(res.data);

  if (hasPeerToFlat(id)) {
    applyPeerDetailToFlat(payload, id, res.data);
    // Abuse: progressive threat merge (VT+score) — ayrı UX yolu
    if (id === 'abuse') {
      const vtLevel = String(payload.threatLevelVt ?? payload.threatLevel ?? 'clean');
      if (signals?.score != null) {
        payload.threatLevel = combineIpThreatLevel(vtLevel, signals.score);
      } else if (signals?.threatLevel) {
        payload.threatLevel = signals.threatLevel;
      }
      if (!payload.threatLevelVt) {
        payload.threatLevelVt = vtLevel;
      }
    } else if (id === 'usom' && !res.ok && !payload.usom) {
      payload.usom = {
        ok: false,
        applicable: true,
        listed: false,
        error: res.error || 'USOM lookup failed',
        errorKey: res.errorKey || 'errorUsomGeneric',
        ...(res.errorVars ? { errorVars: res.errorVars } : {}),
      };
    }

    const status =
      res.status ||
      (res.ok ? 'ok' : res.errorKey === 'errorPeerTimeout' ? 'error' : 'error');
    const cardDetail =
      detail ??
      (id === 'abuse'
        ? payload.abuseipdb
        : id === 'usom'
          ? payload.usom
          : undefined);
    upsertPresentationCard(payload, {
      id,
      status: res.ok ? 'ok' : status === 'disabled' || status === 'skipped' ? status : 'error',
      ...(signals ? { signals } : {}),
      detail: cardDetail ?? null,
      ...(res.error ? { error: res.error } : {}),
      ...(res.errorKey ? { errorKey: res.errorKey } : {}),
      ...(res.errorVars ? { errorVars: res.errorVars } : {}),
    });
    return;
  }

  if (res.data != null) {
    if (detail != null) {
      payload[`${id}Detail`] = detail;
    }
    upsertPresentationCard(payload, {
      id,
      status: res.ok ? 'ok' : 'error',
      ...(signals ? { signals } : {}),
      detail: detail ?? null,
      ...(res.error ? { error: res.error } : {}),
      ...(res.errorKey ? { errorKey: res.errorKey } : {}),
      ...(res.errorVars ? { errorVars: res.errorVars } : {}),
    });
  }
}
