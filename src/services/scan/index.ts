// Preset, rate limit, peer entegrasyonlar ve scoring ile tarama sonucu üretir.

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
export { toLegacyScanPayload, fromLegacyScanPayload } from './payload';
export { composePresentation, composeAggregateThreat } from './compose';
export type { ScanPresentation, ScanPresentationCard } from './compose';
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
  runScanWithSideEffects,
  handleScanInputWithSource,
  handleScanInputStreaming,
  persistFinalScanResult,
  persistPartialScanResult,
  scanErrorResult,
} from './with-side-effects';
export type { ScanSource, ScanSideEffectOptions } from './with-side-effects';
