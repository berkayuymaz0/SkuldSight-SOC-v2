# ADR-001: Peer-canonical ScanResult vs legacy flat

- Status: Accepted
- Date: 2026-07-21
- Scope: `services/scan`, `shared/scan`, UI threat cards, history

## Context

Scan sonuçları üç şekilde taşınıyor: peer `ScanResult.byIntegration`, legacy flat (`abuseipdb`/`usom`/`stats`), ve `ScanPresentationView`. Her peer değişikliği 3–4 şekli senkron tutmayı gerektiriyor.

## Decision

**Balanced:** Canonical write model = `ScanResult` → `composePresentation`. UI/content `presentation.cards` / `peerSlots` okur. Flat yalnızca history/CSV export adapter’ında üretilir.

## Alternatives considered

- Conservative: Dokümante et; yeni flat alan ekleme.
- Balanced: (seçildi) Presentation-first UI; flat boundary-only.
- Radical: Runtime’dan flat’i tamamen sil (ADR-010).

## Consequences

- Positive: Tek okuma sözleşmesi; Nth peer maliyeti düşer.
- Negative: Geçiş süresince dual-read flag gerekebilir.
- Migration: A7 dilimleri; Accept before A7 flip.
- Rollback: Dual-read flag / hydrate geri aç.

## Fitness / verification

- [x] UI `abuseipdb|usom|stats` rg fitness (`fitness:ui-flat-peers`) — strangler allowlist
- [x] compose/presentation unit tests
- [ ] popup + content smoke
- [ ] docs updated
