# ADR-012: SW-only secret store

- Status: Accepted
- Date: 2026-07-21
- Scope: messaging keys API, options, popup, GUVENLIK

## Context

ADR-006 Balanced sonrası UI hâlâ trusted context’te raw key okuyabilir.

## Decision

**Radical:** `SAVE_API_KEY` / `CLEAR_API_KEY` / `HAS_API_KEY` / test — SW yazar. UI presence/quota DTO only. Completes ADR-006.

## Alternatives considered

- Trusted-UI persist forever — rejected for privacy boundary clarity.
- Radical SW-only — selected Faz B.

## Consequences

- Positive: Docs claim doğru; content zaten gated.
- Negative: Options form messaging latency.
- Rollback: Trusted UI storageGet.

## Fitness / verification

- [ ] rg no UI storageGet of api key material
- [ ] GUVENLIK absolute
