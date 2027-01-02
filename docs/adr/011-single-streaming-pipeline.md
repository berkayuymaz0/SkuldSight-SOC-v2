# ADR-011: Single streaming pipeline

- Status: Accepted
- Date: 2026-07-21
- Scope: orchestrator, with-side-effects, ports batch/context

## Context

ADR-004 dual path bakım maliyeti; failure domain ikiye ayrık.

## Decision

**Radical (shipped as primary surfaces):** Popup / content / batch / context-menu streaming core kullanır (`handleScanInputStreaming`). Supersedes ADR-004.

**Secondary (clarified 2026-12-10):** Live reanalyze uses `scanIoc` + `ReanalyzeSyncOnly` (`skipAsyncPeers`) — **Phase A sync-only**, not `completeAsyncScanPeers`. `runScanPrepared`, `completeAsyncScanPeers`, `needsAsyncPeerPhase`, `runAsyncPeerLookups`, `runScanWithSideEffects` and `handleScanInputWithSource` were **removed on 2026-12-20** (no production callers); use streaming + `skipAsyncPeers` expansion via `resolveStreamingSkipIds`.

## Alternatives considered

- Keep dual forever — rejected.
- Radical unify — selected Faz B (primary surfaces).

## Consequences

- Positive: Tek progressive model canlı yüzeylerde.
- Negative: Sync Phase-B stack is orphan maintenance until deleted (Wave 2 remediation).
- Rollback: N/A for flag; streaming clients stay.
- B5: `chrome.storage.session` scan intent (`skuldsightScanIntent`) scan start'ta yazılır, final/abort'ta temizlenir. Popup/sidepanel tekil Stop UI shipped (`#btn-single-stop` → port disconnect); session-intent BG bookkeeping olarak kalır.

## Fitness / verification

- [x] Primary surfaces use `handleScanInputStreaming`
- [x] Reanalyze = sync-only `scanIoc` (no live `completeAsyncScanPeers`)
- [x] `runScanWithSideEffects` / `handleScanInputWithSource` and the non-streaming Phase B removed (2026-12-20)
- [ ] Batch + context smoke
