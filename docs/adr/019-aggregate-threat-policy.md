# ADR-019: Cross-peer aggregateThreatFromPeers verdict policy

- Status: Accepted
- Date: 2026-12-10
- Scope: `src/shared/scan/aggregate-threat.ts`, `compose.ts`, UI dominance

## Context

Multi-peer scans need a single aggregate threat for hero/copy summary without UI re-implementing peer math.

## Decision

**Balanced:** Canonical aggregate lives in `shared/scan/aggregate-threat` (Chrome-free); compose attaches it to presentation. UI may apply open-policy for which peer panel opens, but does not redefine aggregate score.

## Alternatives considered

- UI-only dominance — rejected (history/CSV drift).
- Radical: ML/scoring engine (Heimdall) owns aggregate — deferred until Heimdall ships.

## Consequences

- Positive: One policy for wire + history.
- Negative: Policy changes require shared + UI open-policy review.
- Rollback: Previous heuristic constants.

## Fitness / verification

- [ ] compose tests cover aggregate attachment
