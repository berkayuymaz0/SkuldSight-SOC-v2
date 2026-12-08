# Katkı Rehberi

Bu doküman SkuldSight SOC'a kod katkısı yaparken uyulması gereken kuralları ve PR öncesi kontrol listesini tanımlar.

## Temel ilkeler

1. **Minimal diff** — İstenmeyen refactoring veya scope genişlemesi yapmayın
2. **Mevcut desenlere uyum** — Yeni abstraction eklemeden önce benzer modüllere bakın
3. **Chrome-free core** — Test edilebilir mantığı `src/core/` altında tutun
4. **Güvenlik invariant'ları** — API key content script'e sızmaz; private IP guard korunur
5. **i18n zorunluluğu** — Kullanıcıya görünen her string EN + TR
6. **Modül sınırları** — [MODUL_SINIRLARI.md](./MODUL_SINIRLARI.md) import kurallarına uyun

## PR boyutu ve sahiplik

- **Tek PR = tek modül veya tek alt klasör** (ör. `ui/popup/result/`, `background/handlers/`)
- **400+ satır diff** → mümkünse bölün
- **`ProtocolMap` değişikliği** → background + UI reviewer gerekir
- Barrel import (`@/shared/index`) yerine doğrudan modül import tercih edin
- Modül sahipliği tablosu: [MODUL_SINIRLARI.md](./MODUL_SINIRLARI.md)

## PR öncesi doğrulama

Her PR merge öncesi şu komutlar **hatasız** geçmelidir:

```bash
npm test
npm run test:coverage
npm run typecheck
npm run lint
npm run lint:css
npm run fitness
npm run build
```

`fitness` için yerel `rg` (ripgrep) gerekir. Güvenlik değişikliklerinde [GUVENLIK.md](./GUVENLIK.md) smoke test checklist'ini manuel uygulayın. Büyük değişikliklerde [MULTI_AGENT_CODE_REVIEW.md](./MULTI_AGENT_CODE_REVIEW.md) / skill `skuldsight-multi-agent-review` önerilir.

## Değişiklik türüne göre checklist

### UI string / çeviri

- [ ] `src/i18n/messages/en.ts` ve `src/i18n/messages/tr.ts` — her iki dil güncellendi
- [ ] Erişilebilirlik metinleri (`aria-label`, `title`) hardcoded değil — `data-i18n-aria-label` / `data-i18n-title` + i18n anahtarı
- [ ] Hardcoded string eklenmedi
- [ ] Popup ve side panel aynı i18n kaynağını kullanıyor

### Popup / options UI

- [ ] DOM mantığı `src/ui/` altında
- [ ] Background ile iletişim `sendMessage` veya port üzerinden
- [ ] Doğrudan `fetch()` veya API key erişimi yok
- [ ] Options sekmeleri / hash routing güncellendiyse [MIMARI.md](./MIMARI.md) ve [DEPOLAMA.md](./DEPOLAMA.md) uyumlu
- [ ] Yeni options storage anahtarları content settings'e eklenmedi

### Content script

- [ ] Yalnızca `getContentSettings()` ile ayar alınıyor
- [ ] `vt-single` port kullanımı korunuyor
- [ ] Rate limit davranışı bozulmadı

### Yeni background mesaj tipi

- [ ] `src/messaging/protocol.ts` — şema + `ProtocolMap` + `payloadSchemas`
- [ ] `src/messaging/sender-guards.ts` — `MESSAGE_CONTEXT_MATRIX`
- [ ] `src/background/handlers/messages.ts` — handler kaydı
- [ ] [MESAJLASMA.md](./MESAJLASMA.md) güncellendi (gerekirse)

### Wire `errorKey` / kullanıcıya görünen hata

- [ ] Yeni wire `errorKey` → `src/i18n/error-keys.ts` (`ERROR_MESSAGE_KEYS`) + `messages/en.ts` / `messages/tr.ts` aynı anahtar
- [ ] `npm test -- src/i18n/error-keys.test.ts` geçiyor (producer literal ↔ katalog)
- [ ] Ham İngilizce fallback yerine `errorKey` (+ isteğe `errorVars`) tercih edilir

### Yeni HTTP endpoint / entegrasyon

- [ ] [`.cursor/skills/skuldsight-add-integration/`](../.cursor/skills/skuldsight-add-integration/) checklist (catalog + `registerIntegrationKit` + `PEER_TO_FLAT` + Options `mount-bindings`)
- [ ] `wxt.config.ts` — elle dokunma; `host_permissions` + CSP `connect-src` catalog’dan türetilir
- [ ] `configs.ts` / rate retry — elle dokunma; `catalog.retry` → `RETRY_CONFIGS`
- [ ] Fan-out / compose — dokunma (peer-agnostic)
- [ ] Key’li: vault enum + Options API key / test; keyless: enable + rate-save yeterli
- [ ] [ENTEGRASYONLAR.md](./ENTEGRASYONLAR.md) güncellendi (gerekirse)

### Storage değişikliği

- [ ] `StorageSchema` güncellendi
- [ ] API key anahtarları content settings'e eklenmedi
- [ ] UI katmanı `@/shared/storage-gateway` kullanıyor (`@/services/storage` değil)
- [ ] Gerekirse unit test eklendi
- [ ] [DEPOLAMA.md](./DEPOLAMA.md) güncellendi (gerekirse)

### Güvenlik / CSP / permissions

- [ ] Minimum permission ilkesi
- [ ] Smoke test checklist uygulandı
- [ ] [GUVENLIK.md](./GUVENLIK.md) güncellendi (gerekirse)

### Scoring / IoC mantığı

- [ ] Mantık `src/core/` altında (Chrome import yok)
- [ ] Unit test eklendi veya mevcut testler güncellendi
- [ ] `detectIoc` / `assertPublicRoutableIp` edge case'leri korundu

## Kod stili

- TypeScript strict mod; `any` kullanımından kaçının
- Path alias: `@/` → `src/`
- Async hatalar anlamlı `errorKey` ile UI'ya iletilir (i18n lookup)
- Gereksiz yorum eklemeyin; yalnızca non-obvious business logic açıklansın

## Commit mesajları

- Odak: **neden** (why), ne değil (what listesi)
- Türkçe veya İngilizce tutarlı kullanın (ekip tercihine göre)
- Conventional prefix önerilir: `fix:`, `feat:`, `docs:`, `refactor:`, `test:`

## Dokümantasyon güncelleme

Kod değişikliği davranışı etkiliyorsa ilgili `docs/` dosyasını aynı PR'da güncelleyin.

## Test yazımı

Vitest, Node ortamında çalışır. Chrome API gerektiren mantığı service katmanından ayırın.

Mevcut test örnekleri:

- `src/core/ioc/detect.test.ts`
- `src/core/scoring/engine.test.ts`
- `src/core/schemas/scan-result.test.ts`
- `src/messaging/sender-guards.test.ts`
- `src/shared/presets.test.ts`
- `src/shared/summary/summary.test.ts`
- `src/services/rate-limiter/registry.test.ts`
- `src/services/scan/orchestrator.test.ts`
- `src/services/integrations/vt/parse/stats.test.ts`
- `src/services/integrations/vt/parse/relationships.test.ts`

Coverage eşikleri: `npm run test:coverage` (`vitest.config.ts` içinde modül bazlı).

## İlgili dokümanlar

- Geliştirme ortamı: [GELISTIRME.md](./GELISTIRME.md)
- Güvenlik smoke test: [GUVENLIK.md](./GUVENLIK.md)
- Dokümantasyon indeksi: [README.md](./README.md)
