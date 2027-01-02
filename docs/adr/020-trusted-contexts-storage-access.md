# ADR-020: TRUSTED_CONTEXTS storage-access gate beside SW-only secrets

- Status: Accepted
- Date: 2026-12-10
- Scope: `src/services/storage-access.ts`, chrome.storage access levels

## Context

ADR-012 removes UI reads of secret material; Chrome still needs access-level / trusted-context gating for storage surfaces.

## Decision

**Balanced:** Keep `storage-access.ts` TRUSTED_CONTEXTS gate as a complementary control next to SAVE/CLEAR/HAS messaging. Secrets remain SW-only; access helper documents who may touch sensitive keys at the platform layer.

## Alternatives considered

- Messaging-only, drop storage-access — rejected (defense in depth).
- Radical: UI never calls chrome.storage — deferred (large Options rewrite).

## Consequences

- Positive: Layered secret boundary.
- Negative: Two mechanisms to keep aligned with catalog vault ids.
- Rollback: Rely solely on ADR-012 messaging.

## Fitness / verification

- [ ] GUVENLIK references both ADR-012 and storage-access
