# ADR-013: Accept IntegrationRuntimeConfig + plugin-kit

- Status: Accepted (Implemented — Dengeli)
- Date: 2026-07-21
- Updated: 2026-07-22
- Scope: catalog, rate-limiter, register-all, summary, peer cards

## Context

ADR-005 Proposed; Feature Shotgun ~12–18 dosya/peer.

## Decision

**Dengeli kit (shipped):**

1. Catalog owns `rateLimit` + `retry` (+ optional `httpTimeoutMs`); `RETRY_CONFIGS` derives from catalog.
2. `registerIntegrationKit({ plugin, summary? })` — SW/`register-all` tek plugin+summary yolu.
3. Peer cards: UI-side `registerPeerUiKit([...])` (services ↛ `@/ui` katman kuralı).
4. Shared `ensureSummaryContributorsRegistered` kalır (UI/content Chrome-free path; Map.set idempotent).
5. Vault SoT = catalog `requiresApiKey` (çapraz: ADR-012).
6. Codegen (hosts/Options/i18n) **yok** — bilinçli sınır.

Optional radical later: catalog codegen, single cross-layer kit package.

## Alternatives considered

- Checklist only — insufficient.
- Full monorepo packages — overkill MV3.
- RuntimeConfig + kit — selected (Dengeli subset implemented).

## Consequences

- Positive: Addability yükselir; summary drift CI’de kilitli.
- Negative: Card hâlâ UI wiring; Options HTML stub elle.
- Rollback: Side-effect register-all + shared summary register-all.

## Fitness / verification

- [x] Drift test uses catalog retry
- [x] Drift: catalog ids ⊆ summary contributors
- [x] Vault ids = catalog `requiresApiKey`
- [ ] New peer touch-list ≤ kit API + one plugin folder (+ UI card + Options HTML — bilinen sınır)
