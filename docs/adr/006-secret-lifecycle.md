# ADR-006: Secret lifecycle

- Status: Accepted (completed by ADR-012)
- Date: 2026-07-21
- Scope: API keys storage, options, popup, services/storage

## Context

HTTP header’ları SW’de; persist trusted UI + SW. TTL clear beş yazıcıda. Docs “yalnızca background okunur” abartılı.

## Decision

**Balanced (Faz A):** Tek TTL owner (services); UI wipe kaldır; presence DTO. **Radical (ADR-012):** SW-only secret store; UI raw key `storageGet` yok.

## Alternatives considered

- Conservative: Docs nuance only.
- Balanced: (Faz A) Single expiry owner.
- Radical: SW-only vault messaging.

## Consequences

- Positive: Race/TTL tutarlılığı; sonra gerçek privacy sınırı.
- Negative: Options UX messaging’e bağlanır (B3).
- Rollback: UI clear paths.

## Fitness / verification

- [ ] Single clear path rg
- [ ] GUVENLIK wording
- [ ] Options save/test smoke
