# ADR-002: Presentation hydrate boundary

- Status: Accepted (partial)
- Date: 2026-07-21
- Scope: `shared/scan/presentation.ts`, popup/content render entry

## Context

`applyPresentationToFlatPayload` hem SW compose sonrası wire’da hem UI/content’te çağrılıyor; peer→flat ikinci kez yazılıyor.

## Decision

**Balanced (partial):** Hedef hydrate tek sınırda (SW compose / port envelope). Tam UI hydrate kaldırma henüz uygulanmadı — popup/content/history reopen yolları hâlâ `applyPresentationToFlatPayload` çağırır (streaming partial/final, Recent History reopen, content panel). Radical’de fonksiyon silinir (ADR-010).

## Alternatives considered

- Conservative: Yorum + tek call-site dokümantasyonu.
- Balanced: (seçildi, kısmen) UI/content hydrate kaldırma; SW tek yazar — UI call-site’lar hâlâ aktif.
- Radical: Hydrate + flat alanları sil.

## Consequences

- Positive: SW compose birincil yazar; UI hydrate geriye dönük/history bridge olarak kalır.
- Negative: Dual-write riski devam eder; eski SW build’lerle kısa süreli alias ihtiyacı.
- Rollback: UI hydrate bilinçli olarak korunuyor (partial kabul).

## Fitness / verification

- [x] presentation unit tests
- [ ] streaming partial/final smoke (UI hydrate hâlâ gerekli)
- [x] docs MESAJLASMA
