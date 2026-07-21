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

## Fitness / verification

- [ ] No flat peer fields on wire types
- [ ] History migrate + export
- [ ] Smoke popup/content
