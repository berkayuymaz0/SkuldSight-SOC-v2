// Wire DTO assembly — presentation view + optional legacy flat bridge (ADR-010).

import { threatLevelSchema } from '@/core/schemas/scan-result';
import { isLegacyFlatBridgeEnabled } from '@/shared/scan/legacy-flat-bridge';
import type { ScanPresentationView } from '@/shared/scan/presentation';

import { composePresentation, type ScanPresentation } from './compose';
import type { ScanPayload } from './payload';
import type { ScanResult } from './result';

function wireThreatLevel(level: string): ScanPayload['threatLevel'] {
  const parsed = threatLevelSchema.safeParse(level);
  return parsed.success ? parsed.data : 'unknown';
}

export interface ScanRunResult extends ScanPayload {
  queued?: boolean;
  queueAhead?: number;
  /** Canonical peer sonuçları — SW-internal (Phase B / cache). Wire'a gönderilmez (ADR-010). */
  scanResult?: ScanResult;
  /** Wire presentation view (no legacy/byIntegration). */
  presentation?: ScanPresentationView;
  /** Hâlâ çalışan peer id'leri (streaming partial). */
  pendingPeers?: string[];
  /** Geriye uyumluluk: pendingPeers.length > 0. */
  asyncPeersPending?: boolean;
  /** Non-streaming path: Phase B (async peer) denemesi hata fırlattı — peer sonucu eksik kalmış olabilir. */
  asyncPeersFailed?: boolean;
  /** History/analytics/context persist failed after an otherwise ok scan. */
  persistError?: boolean;
}

/** ScanRunResult minus SW-internal `scanResult` — safe to postMessage/sendMessage (ADR-010). */
export type WireScanRunResult = Omit<ScanRunResult, 'scanResult'>;

/** Strip SW-internal `scanResult` (byIntegration) before putting a ScanRunResult on the wire. */
export function toWireScanPayload(result: ScanRunResult): WireScanRunResult {
  const { scanResult: _scanResult, ...wire } = result;
  return wire;
}

/** Strip SW-internal fields before putting presentation on the wire. */
export function toPresentationView(presentation: ScanPresentation): ScanPresentationView {
  return {
    ioc: presentation.ioc,
    iocKind: presentation.iocKind,
    ok: presentation.ok,
    cards: presentation.cards,
    ...(presentation.aggregateThreat
      ? { aggregateThreat: presentation.aggregateThreat }
      : {}),
    ...(presentation.error ? { error: presentation.error } : {}),
    ...(presentation.errorKey ? { errorKey: presentation.errorKey } : {}),
    ...(presentation.errorVars ? { errorVars: presentation.errorVars } : {}),
  };
}

/**
 * Wire DTO from canonical ScanResult.
 * Default (ADR-010): presentation + scanResult + minimal meta — no flat peer spread.
 * `LEGACY_FLAT_BRIDGE=1`: restore pre-B1 `...presentation.legacy` spread.
 */
export function toRunResult(
  scanResult: ScanResult,
  extras?: Pick<ScanRunResult, 'queued' | 'queueAhead' | 'pendingPeers' | 'asyncPeersPending'>,
): ScanRunResult {
  const pendingPeers = extras?.pendingPeers ?? [];
  // Mid-stream: do not surface errorNoProvider while peers are still pending
  const suppressNoProvider =
    pendingPeers.length > 0 && scanResult.errorKey === 'errorNoProvider';
  const presentationSource = suppressNoProvider
    ? { ...scanResult, ok: true, error: undefined, errorKey: undefined, errorVars: undefined }
    : scanResult;
  const legacyBridge = isLegacyFlatBridgeEnabled();
  const presentation = composePresentation(presentationSource, {
    pendingPeerIds: pendingPeers,
    // Materialize flat bags only when the rollback bridge is on (history/CSV use
    // dedicated toLegacyScanPayload / adapters — not the hot wire path).
    includeLegacy: legacyBridge,
  });
  const wireError = suppressNoProvider ? undefined : scanResult.error;
  const wireErrorKey = suppressNoProvider ? undefined : scanResult.errorKey;
  const wireErrorVars = suppressNoProvider ? undefined : scanResult.errorVars;
  const wireOk = suppressNoProvider ? true : scanResult.ok;
  const wireBase: ScanPayload = legacyBridge
    ? { ...(presentation.legacy ?? {}) }
    : {
        ioc: scanResult.ioc,
        iocKind: scanResult.iocKind,
        ok: wireOk,
        ...(presentation.aggregateThreat
          ? { threatLevel: wireThreatLevel(presentation.aggregateThreat) }
          : {}),
        ...(wireError ? { error: wireError } : {}),
        ...(wireErrorKey ? { errorKey: wireErrorKey } : {}),
        ...(wireErrorVars ? { errorVars: wireErrorVars } : {}),
      };
  return {
    ...wireBase,
    ok: legacyBridge ? wireBase.ok : wireOk,
    ts: scanResult.ts,
    queued: extras?.queued,
    queueAhead: extras?.queueAhead,
    scanResult,
    presentation: toPresentationView(presentation),
    pendingPeers,
    asyncPeersPending:
      extras?.asyncPeersPending ?? (pendingPeers.length > 0 ? true : undefined),
  };
}
