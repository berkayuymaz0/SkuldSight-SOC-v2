# ADR-017: Retain vt-single / vt-batch port names under multi-peer fan-out

- Status: Accepted
- Date: 2026-12-10
- Scope: `ports.ts`, sender-guards, port-session, MESAJLASMA

## Context

Ports were named when VT was the primary peer; fan-out is now multi-peer.

## Decision

**Balanced:** Keep `vt-single` / `vt-batch` Chrome port names for compatibility. Semantics are generic scan streams; docs call out naming legacy.

## Alternatives considered

- Rename to `scan-single` / `scan-batch` — high migration cost for installed clients.
- Radical: One `SCAN_EVENT` port — future ADR if batch/single unify.

## Consequences

- Positive: No break for existing connects.
- Negative: Name implies VT-only.
- Rollback: N/A.

## Fitness / verification

- [ ] MESAJLASMA notes legacy port names
