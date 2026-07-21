# ADR-013: Accept IntegrationRuntimeConfig + plugin-kit

- Status: Accepted
- Date: 2026-07-21
- Scope: catalog, rate-limiter, register-all, summary, peer cards

## Context

ADR-005 Proposed; Feature Shotgun ~12–18 dosya/peer.

## Decision

**Radical:** Catalog owns rate+retry; plugin-kit tek register API (plugin + summary + card). Optional codegen host_permissions. Accepts ADR-005.

## Alternatives considered

- Checklist only — insufficient.
- Full monorepo packages — overkill MV3.
- RuntimeConfig + kit — selected.

## Consequences

- Positive: Addability yükselir.
- Negative: Kit abstraction cost.
- Rollback: Side-effect register-all.

## Fitness / verification

- [ ] Drift test uses catalog retry
- [ ] New peer touch-list ≤ kit API + one plugin folder
