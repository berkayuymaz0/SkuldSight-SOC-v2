// RUN_INTEGRATION_LOOKUP cevabını (PeerLookupData envelope) legacy payload alanlarına uygular.

import { unwrapPeerData } from '@/shared/integrations/peer-data';
import { applyPeerDetailToFlat, hasPeerToFlat } from '@/shared/scan/peer-to-flat';
import { combineIpThreatLevel } from '@/shared/threat-level';
import type { RunIntegrationLookupResponse } from '@/messaging/protocol';

/** Tek peer lookup yanıtını flat ScanResultPayload üzerine yazar. */
export function applyPeerLookupResponse(
  payload: Record<string, unknown>,
  res: RunIntegrationLookupResponse,
): void {
  const id = String(res.integrationId || '');
  const { signals } = unwrapPeerData(res.data);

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
        error: res.error || 'lookup_failed',
      };
    }
    return;
  }

  if (res.data != null) {
    const { detail } = unwrapPeerData(res.data);
    if (detail != null) {
      payload[`${id}Detail`] = detail;
    }
  }
}
