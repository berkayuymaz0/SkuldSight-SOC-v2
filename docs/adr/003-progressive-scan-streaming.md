# ADR-003: Progressive scan — streaming primary

- Status: Accepted
- Date: 2026-07-21
- Scope: `ports.ts`, `handleScanInputStreaming`, fan-out streaming, `messaging/port-protocol.ts`

## Context

vt-single per-peer streaming (`partial`/`final`) kullanıyor; dokümanlar hâlâ Phase A/B + `phase=sync` anlatıyor.

## Decision

**Balanced:** Streaming birincil model (`partial`/`final`). Phase A/B (`completeAsyncScanPeers`) yalnız **reanalyze / sync-only** ikincil yollarda kalır — batch/context streaming core kullanır. Port Zod `phase: partial|final`; `sync` alias bir dilim.

## Alternatives considered

- Conservative: Docs footnote only.
- Balanced: (seçildi) Docs + PortProtocolMap.
- Radical: Sync path sil (ADR-011).

## Consequences

- Positive: Tek progressive sözleşme.
- Negative: Alias drift riski kısa süre.
- Rollback: Alias tut.

## Fitness / verification

- [x] Port schema tests (`src/messaging/port-protocol.test.ts`)
- [x] ENTEGRASYONLAR + MESAJLASMA sync
