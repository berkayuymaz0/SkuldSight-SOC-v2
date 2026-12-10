# ADR-021: Finish presentation hydrate (close ADR-002 residual)

- Status: Accepted
- Date: 2026-12-10
- Scope: UI/content hydrate call-sites, compose legacy, peer-lookup flat writes, fitness:ui-flat-peers

## Context

ADR-002 / ADR-010 are Accepted (partial): SW compose builds presentation; default wire strips flat; UI/content still call `applyPresentationToFlatPayload` and sometimes `applyPeerDetailToFlat`. Triple truth (ScanResult ↔ presentation ↔ legacy flat) remains the top S1 debt.

## Decision

**Balanced strangler (this remediation):**
1. Read-path → cards/`peerSlots`/signals only; ratchet `fitness:ui-flat-peers` down.
2. Stop runtime UI flat writes (`peer-lookup`).
3. Remove streaming-path hydrate; keep history reopen explicit (or SW-only).
4. Lazy/opt-in `includeLegacy` in compose for history/CSV/bridge.
5. When ratchet = 0, Radical delete of runtime flat helpers (separate approval).

**Accepted (2026-12-10 Wave 6):** Streaming hydrate removed from `port-client.ts` and `content/inline-scan.ts`. Runtime `applyPeerDetailToFlat` removed from `peer-lookup`. `composePresentation({ includeLegacy })` defaults false; `LEGACY_FLAT_BRIDGE` is call-time readable.

**Remaining hydrate path:** Recent history reopen in `batch-history.ts` still calls `syncPresentationToRuntimePayload` / `applyPresentationToFlatPayload` (History v2 flat VT seed + stubbed presentation) — intentional reopen boundary. `renderResult` hydrates only when `needsPresentationSync` (missing/stale `peerSlots` or residual flat bags); live SW payloads with matching slots skip. Do not delete history sync until history is presentation-only.

## Alternatives considered

- Conservative: Freeze new flat fields only — insufficient.
- Radical now: Delete all flat + hydrate in one cut — high UX/history risk.

## Consequences

- Positive: Single read model; cheaper peers; ADR-002 completable.
- Negative: History/CSV must keep adapters; temporary dual paths during strangler.
- Rollback: Re-enable hydrate call-sites + raise ratchet baseline.
- Residual closeout: `renderResult` sync is conditional (`needsPresentationSync`); history reopen remains the explicit normalize boundary.

## Fitness / verification

- [x] No streaming `applyPresentationToFlatPayload` in popup/content
- [x] `applyPeerDetailToFlat` absent from runtime UI
- [x] `fitness:ui-flat-peers` maxCount trending to 0
- [x] ADR-002 checklist closed for streaming; this ADR → Accepted (history reopen residual noted)
