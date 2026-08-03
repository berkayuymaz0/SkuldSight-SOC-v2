# ADR-011: Single streaming pipeline

- Status: Accepted
- Date: 2026-07-21
- Scope: orchestrator, with-side-effects, ports batch/context

## Context

ADR-004 dual path bakım maliyeti; failure domain ikiye ayrık.

## Decision

**Radical (shipped as primary surfaces):** Popup / content / batch / context-menu streaming core kullanır. Sync `completeAsyncScanPeers` **reanalyze / sync-only** için secondary olarak tutulur (`SCAN_LEGACY_SYNC` flag shipped edilmedi). Supersedes ADR-004.

## Alternatives considered

- Keep dual forever — rejected.
- Radical unify — selected Faz B (primary surfaces).

## Consequences

- Positive: Tek progressive model canlı yüzeylerde.
- Negative: Sync path hâlâ bakıma açık (reanalyze).
- Rollback: N/A for flag; streaming clients stay.
- B5: `chrome.storage.session` scan intent (`skuldsightScanIntent`) scan start'ta yazılır, final/abort'ta temizlenir. Popup/sidepanel tekil Stop UI shipped (`#btn-single-stop` → port disconnect); session-intent BG bookkeeping olarak kalır.

## Fitness / verification

- [x] Primary surfaces use `handleScanInputStreaming`
- [x] Sync `completeAsyncScanPeers` retained for reanalyze
- [ ] Batch + context smoke
