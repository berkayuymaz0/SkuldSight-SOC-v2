// VT ve AbuseIPDB sinyallerini ağırlıklı kurallarla birleştirip nihai tehdit kararı üretir.

import type { IntegrationSignals, Verdict, Weights } from './types';
import { DEFAULT_WEIGHTS } from './weights';

// Entegrasyon sinyallerinden skor ve threat level hesaplar (şimdilik stub).
export function scoreIoc(
  _signals: IntegrationSignals,
  _weights: Weights = DEFAULT_WEIGHTS,
): Verdict {
  return { score: 0, level: 'clean', reasons: [] };
}
