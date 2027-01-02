# ADR-019: Cross-peer aggregateThreatFromPeers verdict policy

- Status: Accepted
- Date: 2026-12-10
- Scope: `src/shared/scan/aggregate-threat.ts`, `compose.ts`, UI dominance

## Context

Multi-peer scans need a single aggregate threat for hero/copy summary without UI re-implementing peer math.

## Decision

**Balanced:** Canonical aggregate lives in `shared/scan/aggregate-threat` (Chrome-free); compose attaches it to presentation. UI may apply open-policy for which peer panel opens, but does not redefine aggregate score.

**A missing answer is not "clean" (2026-12-27).** When nothing hostile was found, the aggregate stays `unknown` and every surface says "Incomplete" if:

- VirusTotal failed, or its saved key passed the retention period (`errorVtKeyExpired`);
- the user stopped the scan before a source answered (`errorPeerStopped`).

VirusTotal switched off or never given a key does not block "clean": that is the user's choice. The card, the page panel and the copied summary then say that VirusTotal was not asked. All three read `src/shared/scan/coverage.ts`. A hostile verdict is never held back by a missing answer.

## Alternatives considered

- UI-only dominance — rejected (history/CSV drift).
- Radical: ML/scoring engine (Heimdall) owns aggregate — deferred until Heimdall ships.

## Consequences

- Positive: One policy for wire + history.
- Negative: Policy changes require shared + UI open-policy review.
- Rollback: Previous heuristic constants.

## Fitness / verification

- [ ] compose tests cover aggregate attachment
