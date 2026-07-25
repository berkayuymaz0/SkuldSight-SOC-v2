# ADR-010: Drop flat from runtime wire

- Status: Accepted
- Date: 2026-07-21
- Scope: orchestrator wire, UI DTO, history schema v2

## Context

Faz A presentation-first sonrası flat hâlâ wire’da spread ediliyor.

## Decision

**Radical:** Runtime wire = presentation + meta. History v2 JSON. CSV one-way `toLegacy` at export. Flag `LEGACY_FLAT_BRIDGE` bir release.

## Alternatives considered

- Keep Balanced dual-write indefinitely — rejected (debt).
- Radical — selected for Faz B after GATE B.

## Consequences

- Positive: Dual truth biter.
- Negative: History migration; old clients.
- Rollback: `LEGACY_FLAT_BRIDGE=1`.

## History v2 (Recent)

`trimPresentationForHistory` keeps Abuse/USOM card detail summaries and stubs VT card detail to stats / threatLevel / permalink only (no hero/details/engineBreakdown in presentation). Rich VT fields live on the **flat** history payload. When the ADR-010 wire is sparse, `buildRecentHistoryItem` seeds flat list fields from the **raw** VT presentation detail via `seedPayloadFromVtPresentation`, then stubs the stored presentation.

Entries persisted **before** this History v2 trim remain stubby (stats/permalink only); re-scan the IoC to refresh Recent.

## Fitness / verification

- [x] No flat peer fields on wire types (default path; `LEGACY_FLAT_BRIDGE=1` rollback)
- [x] History v2: VT presentation stub + flat seed from raw VT detail for Recent reopen
- [ ] Smoke popup/content
