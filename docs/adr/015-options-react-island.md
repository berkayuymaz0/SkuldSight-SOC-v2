# ADR-015: Options React+ECharts island with vanilla DOM

- Status: Accepted
- Date: 2026-12-10
- Scope: `src/ui/options/dashboard/**`, options mount

## Context

Dashboard needs charts/KPI/event log; rest of Options is vanilla DOM binders.

## Decision

**Balanced:** Coexist — React island only under `ui/options/dashboard/`; other tabs stay vanilla. Shared settings still go through storage gateway / messaging.

## Alternatives considered

- Conservative: Keep vanilla-only dashboard — rejected (ECharts/React already shipped).
- Radical: Entire Options as React — deferred (high blast).

## Consequences

- Positive: Rich analytics without rewriting all Options.
- Negative: Two UI stacks in one surface.
- Rollback: Remove island; restore static dashboard markup.

## Fitness / verification

- [ ] Dashboard imports stay under `ui/options/dashboard`
- [ ] No services imports from React island
