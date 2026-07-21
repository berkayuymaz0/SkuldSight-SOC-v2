# ADR-002: Presentation hydrate boundary

- Status: Accepted
- Date: 2026-07-21
- Scope: `shared/scan/presentation.ts`, popup/content render entry

## Context

`applyPresentationToFlatPayload` hem SW compose sonrası wire’da hem UI/content’te çağrılıyor; peer→flat ikinci kez yazılıyor.

## Decision

**Balanced:** Hydrate tek sınırda (SW compose / port envelope). UI hydrate’i kaldırılır veya no-op; Radical’de fonksiyon silinir (ADR-010).

## Alternatives considered

- Conservative: Yorum + tek call-site dokümantasyonu.
- Balanced: (seçildi) UI/content hydrate kaldırma; SW tek yazar.
- Radical: Hydrate + flat alanları sil.

## Consequences

- Positive: Tek yazım noktası.
- Negative: Eski SW build’lerle kısa süreli alias ihtiyacı.
- Rollback: UI hydrate geri ekle.

## Fitness / verification

- [ ] presentation unit tests
- [ ] streaming partial/final smoke
- [ ] docs MESAJLASMA
