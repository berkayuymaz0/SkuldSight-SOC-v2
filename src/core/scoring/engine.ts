// Heimdall skorlama motoru — şu an stub; ağırlık/kural iskeleti types/weights/rules üzerinden hazır.

import type { IntegrationSignals, Verdict, Weights } from './types';
import { DEFAULT_WEIGHTS } from './weights';

/** Entegrasyon sinyallerinden skor üretir. Stub: her zaman clean / 0. */
export function scoreIoc(
  _signals: IntegrationSignals,
  _weights: Weights = DEFAULT_WEIGHTS,
): Verdict {
  return { score: 0, level: 'clean', reasons: [] };
}
