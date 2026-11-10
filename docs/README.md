# SkuldSight SOC — Yazılım Ekibi Dokümantasyonu

Bu klasör, SkuldSight SOC Chrome eklentisinin geliştirme, mimari ve operasyonel referanslarını içerir. Teknik terimler, dosya yolları ve API adları İngilizce bırakılmıştır.

## Hızlı başlangıç

Yeni gelen geliştirici için önerilen okuma sırası:

1. [GIRIS.md](./GIRIS.md) — Ürün amacı, yüzeyler, dış bağımlılıklar
2. [GELISTIRME.md](./GELISTIRME.md) — Kurulum, build, test, Chrome yükleme
3. [MIMARI.md](./MIMARI.md) — Katmanlar, modül sorumlulukları, bootstrap deseni
4. [MESAJLASMA.md](./MESAJLASMA.md) — Background mesaj protokolü ve güvenlik matrisi
5. [DEPOLAMA.md](./DEPOLAMA.md) — `chrome.storage.local` anahtarları

## Dokümantasyon haritası

| Dosya | İçerik |
|-------|--------|
| [GIRIS.md](./GIRIS.md) | Proje tanımı, teknoloji yığını, extension yüzeyleri |
| [GELISTIRME.md](./GELISTIRME.md) | Geliştirme ortamı, npm script'leri, dev config (`web-ext.config.ts`, `wxt.config.ts`), test ve yayın |
| [MIMARI.md](./MIMARI.md) | Sistem mimarisi, veri akışı, modül rehberi |
| [MESAJLASMA.md](./MESAJLASMA.md) | `ProtocolMap`, sender guards, port tarama |
| [DEPOLAMA.md](./DEPOLAMA.md) | Storage şeması, API key TTL, rate limit |
| [ENTEGRASYONLAR.md](./ENTEGRASYONLAR.md) | VT/Abuse/URLScan/USOM peer deseni, yeni provider ekleme |
| [GUVENLIK.md](./GUVENLIK.md) | CSP, trust boundary, smoke test checklist |
| [KATKI.md](./KATKI.md) | PR öncesi kontrol listesi, kod kuralları |
| [MODUL_SINIRLARI.md](./MODUL_SINIRLARI.md) | Import kuralları, modül sahipliği, fitness (`npm run fitness`) |
| [MULTI_AGENT_CODE_REVIEW.md](./MULTI_AGENT_CODE_REVIEW.md) | 16 agent Inspect-then-Plan code review orkestrasyonu |
| [adr/](./adr/) | Mimari karar kayıtları (presentation-first, streaming, SW-only vault, …) |

## Rol bazlı yönlendirme

### UI / popup / options geliştiricisi

- [MIMARI.md](./MIMARI.md) — `src/ui/`, `src/entrypoints/popup/`, `src/entrypoints/options/`
- [MESAJLASMA.md](./MESAJLASMA.md) — UI'dan background'a mesaj gönderimi
- [DEPOLAMA.md](./DEPOLAMA.md) — Content settings (API key içermez)
- [KATKI.md](./KATKI.md) — i18n kuralı (`src/i18n/messages/en.ts` + `tr.ts`)

### Background / service worker geliştiricisi

- [MIMARI.md](./MIMARI.md) — `src/background/handlers/` merkezi handler katmanı
- [MESAJLASMA.md](./MESAJLASMA.md) — Handler kaydı, port `onConnect`
- [ENTEGRASYONLAR.md](./ENTEGRASYONLAR.md) — Scan orchestrator
- [GUVENLIK.md](./GUVENLIK.md) — Sender doğrulama, rate limit

### Content script geliştiricisi

- [MIMARI.md](./MIMARI.md) — `src/content/`
- [MESAJLASMA.md](./MESAJLASMA.md) — `vt-single` port, content scan rate limit
- [GUVENLIK.md](./GUVENLIK.md) — Content script'e API key sızmaz

### Entegrasyon / threat intel geliştiricisi

- [ENTEGRASYONLAR.md](./ENTEGRASYONLAR.md) — `_template/` plugin deseni + `registerIntegrationKit` / `registerPeerUiKit`
- Skill: [`.cursor/skills/skuldsight-add-integration/`](../.cursor/skills/skuldsight-add-integration/)
- [DEPOLAMA.md](./DEPOLAMA.md) — Rate limit yapılandırması
- [GUVENLIK.md](./GUVENLIK.md) — CSP `connect-src` güncellemesi

### Güvenlik / release sorumlusu

- [GUVENLIK.md](./GUVENLIK.md) — Pre-release ve smoke test checklist
- [GELISTIRME.md](./GELISTIRME.md) — `npm run zip` ile paketleme
- [MULTI_AGENT_CODE_REVIEW.md](./MULTI_AGENT_CODE_REVIEW.md) — yayın öncesi 16 agent review

## Fitness & CI

PR / `main` CI `npm run fitness` çalıştırır (ripgrep `rg` gerekir). Detay: [MODUL_SINIRLARI.md — Fitness](./MODUL_SINIRLARI.md#fitness-ci).

| Komut | Amaç |
|-------|------|
| `fitness:chrome-core` | `src/core` Chrome-free |
| `fitness:layer-imports` | Yasak katman import’ları |
| `fitness:ui-flat-peers` | UI flat peer alan ratchet |
| `fitness:catalog-drift` | Catalog ↔ registry ↔ PEER_TO_FLAT |

## Kök README

Proje kökündeki [README.md](../README.md) İngilizce ürün sayfasıdır (özellikler, kurulum, yapılandırma); bu `docs/` klasörü ise Türkçe yazılım ekibi referansıdır. Tek paket yükseltme notları (2.0.1 → 2.1.2) ekip bilgilendirmesinde / release açıklamasında tutulur.
