import type { ScanResultPayload } from '@/ui/popup/state';
import type { ScanPresentationCardView } from '@/shared/scan/presentation';
import { combineThreatLevels } from '@/shared/threat-level';
import { peerSignals } from '@/shared/scan/peer-slot-read';

/** Replace the submitted peer's result without reviving an older aggregate verdict. */
export function mergeSubmittedUrlscanResult(
  payload: ScanResultPayload,
  result: Record<string, unknown>,
): ScanResultPayload {
  const level = result.classification === 'malicious' ? 'malicious'
    : result.classification === 'legitimate' ? 'clean' : 'unknown';
  const cards: ScanPresentationCardView[] = payload.presentation?.cards
    ? [...payload.presentation.cards]
    : Object.entries(payload.peerSlots ?? {}).map(([id, slot]) => ({
      id, ...slot, signals: peerSignals(payload, id), status: slot.status || 'error', detail: slot.detail ?? null,
    }));
  const card: ScanPresentationCardView = {
    id: 'urlscan', status: 'ok', signals: { threatLevel: level }, detail: { urlscan: result },
  };
  const index = cards.findIndex(c => c.id === card.id);
  if (index >= 0) cards[index] = card;
  else cards.push(card);
  let aggregate = 'unknown';
  for (const peer of cards) {
    const threat = peer.status === 'ok' ? peer.signals?.threatLevel : undefined;
    if (threat === 'clean' || threat === 'suspicious' || threat === 'malicious') {
      aggregate = combineThreatLevels(aggregate, threat);
    }
  }
  return {
    ...payload,
    threatLevel: aggregate,
    peerSlots: { ...payload.peerSlots, urlscan: card },
    presentation: {
      ...payload.presentation,
      ioc: payload.ioc || '', iocKind: payload.iocKind || '', ok: true,
      aggregateThreat: aggregate, cards,
    },
  };
}
