/**
 * Public `@/shared/scan` barrel — prefer this from UI/content.
 *
 * ## Ownership (docs/MODUL_SINIRLARI.md)
 * | Slice | Modules | Role |
 * |-------|---------|------|
 * | **wire** | `presentation`, `peer-slot-read`, `peer-status`, `timeouts` | Presentation view types/helpers, peer dual-read, deadlines |
 * | **session** | `port-session`, `batch-port-session`, `port-session-cancel`, `port-terminal` | Port session factories + cancel/soft-terminal policy |
 * | **history** | (internal) `history-trim`, `finalize-pending-payload`, `peer-to-flat` | Persist/trim/mapper — import via barrel for compat; prefer not new deep UI imports |
 */

// --- wire (public) ---
export type {
  ScanPresentationCardStatus,
  ScanPresentationCardView,
  ScanPresentationView,
} from './presentation';
export {
  shouldShowPeerCard,
  needsPresentationSync,
  syncPresentationToRuntimePayload,
  applyPresentationToFlatPayload,
} from './presentation';

export type { PeerSlotLike, PeerSlotStatus, PeerSlotsBag } from './peer-status';
export { peerSlotStatus, isPeerPending, hasAnyPendingPeer } from './peer-status';

export type { PeerReadPayload } from './peer-slot-read';
export {
  getPeerSlot,
  peerSignals,
  resolveAbuseDetail,
  resolveUsomDetail,
  resolvePeerDetail,
  resolveVtDetail,
  isVtUnavailable,
  resolveVtUiField,
  resolveVtDetails,
  resolveVtStats,
  peerHasRenderableData,
} from './peer-slot-read';

export {
  PEER_LOOKUP_TIMEOUT_MS,
  VT_PEER_LOOKUP_TIMEOUT_MS,
  PHASE_B_TIMEOUT_MS,
  INLINE_SCAN_TIMEOUT_MS,
  SINGLE_SCAN_TIMEOUT_MS,
  INTEGRATION_LOOKUP_TIMEOUT_MS,
  BATCH_HEARTBEAT_MS,
  BATCH_SILENCE_TIMEOUT_MS,
} from './timeouts';

// --- session (public) ---
export type {
  SingleScanPortPostPayload,
  CreateSingleScanPortSessionOptions,
  SingleScanPortSession,
  ScanPortResultLike,
  SingleScanPortDecision,
} from './port-session';
export { createSingleScanPortSession } from './port-session';

export type {
  BatchPortMessage,
  CreateBatchScanPortSessionOptions,
  BatchScanPortSession,
} from './batch-port-session';
export { createBatchScanPortSession } from './batch-port-session';

export type { DisconnectablePort } from './port-session-cancel';
export { bumpSessionAndDisconnect } from './port-session-cancel';

export {
  PORT_SOFT_TERMINAL_KEYS,
  softTerminalErrorKeyFor,
  decidePortInterrupt,
} from './port-terminal';
export type {
  PortSoftTerminalReason,
  PortInterruptReason,
  PortInterruptDecision,
} from './port-terminal';

// --- history / internals (compat re-exports; not a public recommendation) ---
/** @internal Prefer services/plugins; re-exported for existing UI dual-read callers. */
export {
  PEER_TO_FLAT,
  hasPeerToFlat,
  applyPeerDetailToFlat,
  vtToLegacyFields,
  abuseToLegacyFields,
  usomToLegacyFields,
  urlscanToLegacyFields,
  abusechToLegacyFields,
} from './peer-to-flat';

/** @internal History/persist path — prefer not new UI deep imports. */
export {
  trimPayloadForHistory,
  trimPresentationForHistory,
  buildRecentHistoryItem,
  seedPayloadFromVtPresentation,
} from './history-trim';

/** @internal Soft-finalize helpers — session cancel path; re-exported for compat. */
export {
  finalizePendingScanPayload,
  finalizeWithTerminalResult,
  finalizePendingOnUserCancel,
} from './finalize-pending-payload';
export type {
  PendingFinalizableCard,
  PendingFinalizablePayload,
} from './finalize-pending-payload';

export { aggregateThreatFromPeers } from './aggregate-threat';
export { mergePreservedPeersAfterVtReanalyze } from './merge-reanalyze-peers';
export { isNoMatchScanFailure, promoteNoMatchScanResult } from './no-match';
export type { NoMatchScanLike } from './no-match';

export type { PeerSummaryKind } from './peer-summary';
export {
  resolvePeerSummaryKind,
  resolvePeerSummaryKindForPeer,
  genericPeerSummaryI18nKey,
} from './peer-summary';
