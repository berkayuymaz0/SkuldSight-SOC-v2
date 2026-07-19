// Scan preset profil yükleme + Heimdall stub wiring (VT enrich → integrations/vt/enrich).

import type { ScanResultPayload } from '@/core/schemas/ui-scan-payload';
import type { AbuseEnrichmentResult } from '@/services/integrations/abuse';
import type { UsomLookupResult } from '@/services/integrations/usom';
import type { VtStats, ScanPayload } from '@/shared/scan/legacy-payload';
import { loadScanPresetProfile } from '@/services/settings/scan-presets';
import { backfillCustomVerdictOnPayload as backfillCustomVerdictOnPayloadShared } from '@/shared/heimdall';

export { loadScanPresetProfile };

/**
 * Heimdall stub: imza korunur (orchestrator / handlers), customVerdict yazılmaz.
 * Motor aktif edildiğinde scoreIoc + shared/heimdall signals ile doldurulacak.
 */
export function wireCustomVerdict(
  _payload: ScanPayload,
  _stats: VtStats,
  _abuse: AbuseEnrichmentResult | null,
  _usom: UsomLookupResult | null,
  _enabled: boolean,
): void {
  // no-op while Heimdall scoring is stubbed
}

/** Scan pipeline payload'ına Heimdall verdict ekler (shared backfill; stub'da no-op). */
export function backfillCustomVerdictOnPayload(payload: ScanPayload): void {
  backfillCustomVerdictOnPayloadShared(payload as ScanResultPayload);
}
