# ADR-014: Content send-to-background proxy vs typed messaging

- Status: Accepted
- Date: 2026-12-10
- Scope: `src/content/send-to-background.ts`, `src/messaging/**`, content bundle

## Context

Content must not import `@/messaging` (bundle + layer law). It still needs typed SW RPCs.

## Decision

**Balanced:** Keep a thin `send-to-background` stringly proxy for `sendMessage`. Port path uses `shared/scan/port-session*` (documented exception). Do not pull the messaging barrel into content.

## Alternatives considered

- Conservative: Status quo without ADR — rejected (undocumented one-way door).
- Radical: Non-Zod guards in content; full Zod only in BG/popup — deferred unless bundle budget forces it.

## Consequences

- Positive: Content stays off messaging/services; ESLint enforces.
- Negative: Transitive Zod via port-session remains.
- Rollback: N/A (current design).

## Fitness / verification

- [x] ESLint bans `content → @/messaging`
- [x] Document approved transitive path in MODUL_SINIRLARI
