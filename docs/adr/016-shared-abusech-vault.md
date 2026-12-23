# ADR-016: Shared abuse.ch vault across three peer IDs

- Status: Accepted
- Date: 2026-12-10
- Scope: ThreatFox / URLhaus / MalwareBazaar, vault keys, Options abusech tab

## Context

Three catalog peers share one Abuse.ch API key product surface.

## Decision

**Balanced:** One vault key (`abusechApiKey` family) spanning `threatfox|urlhaus|malwarebazaar`; Options single abuse.ch tab; `withVault` serializes SW access (since 2.3.3 review: one queue for every vault id, not only abuse.ch). Catalog `requiresApiKey` + vault id drift-tested.

## Alternatives considered

- Per-peer keys — rejected (product UX + provider reality).
- Radical: Separate vault per id — rejected.

## Consequences

- Positive: One save/clear/HAS path; catalog drift covers vault ids.
- Negative: Clearing key disables three peers at once (intended).
- Rollback: Split vault keys (migration required).

## Fitness / verification

- [x] `registry.drift.test` vault ↔ catalog
- [ ] ENTEGRASYONLAR documents shared vault
