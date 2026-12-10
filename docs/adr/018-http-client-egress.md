# ADR-018: Centralized http-client as sole integration/feed egress

- Status: Accepted
- Date: 2026-12-10
- Scope: `src/services/http-client.ts`, integrations, feeds, rate-limiter

## Context

Providers and feeds need shared retry, throttle, abort, and error shaping.

## Decision

**Balanced:** All integration/feed HTTP goes through `services/http-client` (+ response helpers). Rate-limiter wraps throttle; plugins do not call raw `fetch` for provider APIs.

## Alternatives considered

- Per-plugin fetch — rejected (retry/throttle drift).
- Radical: Move client to shared Chrome-free — rejected (Chrome/SW coupling).

## Consequences

- Positive: One egress policy; easier abort/timeout.
- Negative: http-client becomes a hotspot module.
- Rollback: Per-provider fetch (not recommended).

## Fitness / verification

- [ ] Spot-check no raw fetch in `services/integrations/*/lookup*`
