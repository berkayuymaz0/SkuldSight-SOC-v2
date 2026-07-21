# ADR-005: IntegrationRuntimeConfig

- Status: Accepted
- Date: 2026-07-21
- Scope: `shared/integrations/catalog`, rate-limiter, plugins

## Context

Rate defaults catalog’da; retry `RETRY_CONFIGS` ayrı; `plugin.rateLimit` ölü; drift fitness yok.

## Decision

**Balanced (Faz A):** Drift test + checklist. **Radical (ADR-013):** Catalog owns rate+retry; plugin-kit register API.

## Alternatives considered

- Conservative: Drift test only.
- Balanced: Retry nested in catalog (partial).
- Radical: Full RuntimeConfig + kit/codegen.

## Consequences

- Positive: Tek SoT for runtime meta.
- Negative: Catalog şişebilir — alanları dar tut.
- Rollback: RETRY_CONFIGS dosyası geri.

## Fitness / verification

- [ ] Drift test
- [ ] register-all / kit
