// Heimdall ayarı ve UI backfill (motor stub: customVerdict yazılmaz).

import type { ScanResultPayload } from '@/core/schemas/ui-scan-payload';

export { buildIntegrationSignals } from './signals';

export function isHeimdallEnabled(_value?: unknown): boolean {
  // Feature hidden: storage ignored until scoring motor ships.
  return false;
}

/**
 * Stub döneminde customVerdict eklemez.
 * Motor aktif edildiğinde scoreIoc(buildIntegrationSignals(payload)) ile doldurulacak.
 */
export function backfillCustomVerdictOnPayload(_payload: ScanResultPayload): void {
  // no-op while Heimdall scoring is stubbed
}
