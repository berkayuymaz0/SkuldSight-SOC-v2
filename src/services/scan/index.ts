/**
 * `@/services/scan` public facade — background/handlers only.
 * Prefer this barrel over deep `orchestrator` / `fan-out` / `scan-cache` imports (eslint).
 * Internal pipeline (`compose`, `fan-out`) — submodule import in tests only; not UI surface.
 */

export {
  scanIoc,
  scanIocStreaming,
  runScanPrepared,
  runScanPreparedStreaming,
  handleScanInput,
  /** @deprecated Prefer streaming; retained for reanalyze/tests (ADR-011 secondary). */
  completeAsyncScanPeers,
  needsAsyncPeerPhase,
  prepareScanContext,
  toWireScanPayload,
} from './orchestrator';
export type {
  ScanOptions,
  ScanRunResult,
  WireScanRunResult,
  ScanStreamProgress,
  PreparedScanContext,
} from './orchestrator';

export { requestVtReanalysis } from './reanalyze';
export type { VtReanalyzeMessage, VtReanalyzeResult } from './reanalyze';

export type { ScanResult, IntegrationLookupResult, IntegrationLookupStatus } from './result';
export {
  mergeIntegrationLookups,
  mergeScanResults,
  peerData,
  unwrapPeerData,
} from './result';
export type { PeerLookupData, PeerSignals } from '@/core/integrations';
export type { ScanPayload, VtStats, AbuseHistorySummary, UsomPayloadSummary } from './payload';
/** @deprecated Prefer presentation reopen; reverse map is test/history only. */
export { toLegacyScanPayload, fromLegacyScanPayload } from './payload';

/** @internal Prefer submodule import in new code; kept for background/tests. */
export { composePresentation, composeAggregateThreat } from './compose';
/** @internal */
export type { ScanPresentation, ScanPresentationCard } from './compose';
/** @internal Prefer submodule import in new code. */
export { runPeerLookups, runAsyncPeerLookups, runPeerLookupsStreaming, readEnabledMap } from './fan-out';

export { clearScanCache, buildScanCacheKey } from './scan-cache';
export {
  PopupLive,
  ContentCached,
  BatchFast,
  ContextFull,
  ReanalyzeSyncOnly,
  resolveLiveScanPolicy,
  policyToOptions,
} from './policy';
export type { ScanPolicy, ScanPhaseMode } from './policy';
export {
  /** @deprecated Prefer `handleScanInputStreaming` (ADR-011). */
  runScanWithSideEffects,
  /** @deprecated Prefer `handleScanInputStreaming` (ADR-011). */
  handleScanInputWithSource,
  handleScanInputStreaming,
  persistFinalScanResult,
  persistPartialScanResult,
  scanErrorResult,
} from './with-side-effects';
export type { ScanSource, ScanSideEffectOptions } from './with-side-effects';
