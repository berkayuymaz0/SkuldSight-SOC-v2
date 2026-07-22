# Architecture Agents (12)

Her agent **yalnız kendi boyutunda** bulgu üretir. Format: [report-template.md](report-template.md) finding bloğu. Kanıt yoksa bulma.

Ortak kurallar:
- SkuldSight katman yasaları geçerli (`docs/MODUL_SINIRLARI.md`)
- Spekülatif “industry best practice” → ignore; repo kanıtı şart
- Bilinçli split’ler (`ui/popup/state/*`, `content/state.ts`, `content/highlight/*`, `content/panel/*`, port-*, bindings/*, render-*) over-split değil — yanlış katman veya dual-source ise flagle
- Radikal öneri serbest; uygulama yok

---

## A1 — Layer & Import Law

**Odak:** `src/{ui,content,background,services,core,shared,messaging,entrypoints}`

Checklist:
- [ ] Yasak import: ui/content → services|background
- [ ] core → chrome / ui / services
- [ ] messaging → services|ui
- [ ] shared → services (yasak)
- [ ] entrypoints şişkin mi, yoksa bootstrap’a mı delege?
- [ ] Tip-only izinler (`core/schemas`, `core/ioc`) gerçekten tip mi, runtime import mu?
- [ ] Barrel `@/shared/index` vs doğrudan modül — sınır ihlali gizliyor mu?

**Çıktı:** ihlal tablosu (from → to → file:line) + S0/S1

---

## A2 — Coupling & Cohesion Map

**Odak:** üst paketler arası kenar yoğunluğu

Checklist:
- [ ] “Basit feature için kaç paket değişiyor?” (proxy: yeni entegrasyon / yeni peer UI)
- [ ] Circular veya neredeyse-circular (A↔B) paketler
- [ ] God package: tek dizinde orantısız dosya/LOC
- [ ] Unbounded `shared/` / util dumping
- [ ] Chatty cross-module calls (özellikle UI↔messaging↔scan)

**Metod:** import örneklemesi + en büyük dizinler; tam graph zorunlu değil — hotspot’lar yeter

**Çıktı:** hotspot listesi + önerilen sınır çizgisi

---

## A3 — Boundary & Public API

**Odak:** `index.ts` / public export yüzeyi, internal sızıntı

Checklist:
- [ ] Modül public API dar mı? Internals dışarıdan import ediliyor mu?
- [ ] DTO / wire tipleri doğru katmanda mı? (`core/schemas` vs UI local)
- [ ] Presentation vs domain vs legacy payload sınırları net mi?
- [ ] Plugin/registry contract tek giriş noktası mı?

**Çıktı:** sızıntı listesi + “public API olmalı / internal kalmalı” önerisi

---

## A4 — Scan Pipeline Topology

**Odak:** `src/services/scan/**`

Checklist:
- [ ] orchestrator / fan-out / compose / with-side-effects sorumluluk ayrımı
- [ ] Primary: streaming `partial|final` + `pendingPeers` (ADR-011: `handleScanInputStreaming` / `runScanPreparedStreaming`)
- [ ] Secondary sync-only: `needsAsyncPeerPhase` / `completeAsyncScanPeers` / `phaseMode: 'sync-only'`
- [ ] Cache key / flags (`skipAsyncPeers`, `skipPersist`, `bypassCache`; opsiyonel `skipIntegrationIds` / `enabledMap` / preset / `asyncInclusion`) — **`deferAsyncPeers` yok**
- [ ] Dual truth: peer result vs legacy flat vs presentation (`composePresentation` ↔ `toLegacyScanPayload` / `applyPresentationToFlatPayload`)
- [ ] God function / tek dosyada orchestration + IO + mapping

**Çıktı:** as-is pipeline Mermaid + S1+ bulgular + Conservative/Balanced/Radical seçenekler

---

## A5 — Integration Plugin Fitness

**Odak:** `src/services/integrations/**`, `src/shared/integrations/**`, `src/core/integrations/**`

Checklist:
- [ ] Catalog ↔ registry ↔ rate-limit config drift
- [ ] Provider-specific parse/threat UI’ya sızıyor mu?
- [ ] Async vs sync capability doğru yerde mi?
- [ ] Anti-corruption: dış API modeli domain/peer modele mi map’leniyor?
- [ ] Yeni provider eklemek kaç dosya/kaç katman? (friction metriği)

**Çıktı:** drift tablosu + eklenebilirlik skoru (düşük/orta/yüksek)

---

## A6 — Messaging / Port Contracts

**Odak:** `src/messaging/**`, `src/background/handlers/ports.ts`, `src/messaging/port-protocol.ts`, `src/ui/popup/scan/port-client.ts` (+ content `*-port-client` / `port-session*`)

Checklist:
- [ ] Protocol tek kaynak mı? Şema/guard drift
- [ ] Port lifecycle ownership (abort, disconnect, session id)
- [ ] UI client’lar services bilgisini mi taşıyor (sızma)?
- [ ] Batch vs single protokol tutarsızlığı (yapısal)
- [ ] Content proxy (`send-to-background`) bypass edilerek messaging import?

**Çıktı:** sözleşme ihlalleri + lifecycle sahiplik diyagramı

---

## A7 — UI Surface Architecture

**Odak:** `src/ui/popup/**`, `src/ui/options/**`, `src/content/**`

Checklist:
- [ ] Render / state / port-client / helpers sınırları
- [ ] Threat cards / peer shell: presentation hydrate’e mi bağlı, yoksa services shape’i mi kopyalıyor?
- [ ] Options bindings vs settings services sızıntısı
- [ ] Content: IoC core vs DOM vs messaging proxy ayrımı
- [ ] God UI modules (tek dosyada network+DOM+i18n+business)

**Çıktı:** yüzey bazlı sınır ihlalleri + birleştir/ayır önerileri

---

## A8 — Data Ownership & Storage

**Odak:** `storage-keys`, storage-gateway, services/storage, settings, news maps

Checklist:
- [ ] Anahtar sahipliği tek yerde mi? String duplication
- [ ] UI gateway vs services storage çift yazım riski
- [ ] Privacy: ADR-012 `SAVE`/`CLEAR`/`HAS` + presence DTO; vault id seti catalog `requiresApiKey` ile drift?
- [ ] `chrome.storage.onChanged` çoklu yazıcı yarışları
- [ ] Quota / büyük payload (`QUOTA_BYTES`, history, newsReadMap)
- [ ] Analytics / log’a secret yok
- [ ] Cache ownership (scan cache, VT status, news) net mi?
- [ ] Prune/TTL politikası mimari olarak tanımlı mı?

**Çıktı:** ownership matrisi + çakışan yazıcılar

---

## A9 — Resilience & Failure Domains

**Odak:** rate-limiter, abort, timeouts, SW restart, peer pending

Checklist:
- [ ] Failure domain izolasyonu: bir peer timeout tüm taramayı mı öldürüyor?
- [ ] Timeout/abort sinyali uçtan uca mi?
- [ ] Bulkhead: queue vs UI vs content hot-path ayrımı
- [ ] Graceful degradation (provider down) yapısal mı, ad-hoc mı?
- [ ] SPOF: tek orchestrator state / tek port varsayımı

**Not:** Bu agent runtime bug avlamaz; **tasarım** seviyesinde failure isolation bakar.

---

## A10 — Abstraction Quality & Duplication

**Odak:** repo-wide patterns

Checklist:
- [ ] Premature abstraction vs missing abstraction
- [ ] Copy-paste families (single/batch error map, teardown, timeout labels)
- [ ] Leaky abstraction (UI’nın storage shape / VT raw bilmesi)
- [ ] Anemic “mapper hell” vs rich domain uygunluğu (extension bağlamında dengele)
- [ ] Yarım migrasyon (eski + yeni helper yan yana)

**Çıktı:** duplication clusters + extract/merge/delete önerisi

---

## A11 — Evolution & Testability Seams

**Odak:** `*.test.ts`, `vitest.config`, core Chrome-free sınırı

Checklist:
- [ ] Yeni sınırlar test edilebilir mi? (DI / pure functions)
- [ ] Chrome-free core gerçekten free mi?
- [ ] Integration registry reset / mock seam’leri
- [ ] Mimari değişiklik için “fitness function” adayları (rg tabanlı yasak import CI?)
- [ ] Feature flag / strangler noktası var mı?

**Çıktı:** testability gaps + önerilen fitness checks

---

## A12 — Docs vs Reality (C4 / ADR Drift)

**Odak:** `docs/MIMARI.md`, `MODUL_SINIRLARI.md`, `MESAJLASMA.md`, `ENTEGRASYONLAR.md`

Checklist:
- [ ] Dokümandaki katman diyagramı kodla uyumlu mu?
- [ ] Yeni path’ler dokümanda yok mu?
- [ ] Kaldırılmış / rename edilmiş kavramlar dokümanda yaşıyor mu?
- [ ] Karar eksikliği: büyük trade-off ADR’siz mi?
- [ ] As-is C4 Container çiz; to-be yalnızca bulgu varsa

**Çıktı:** drift listesi + ADR aday başlıkları (içerik yazma `plan` modunda)
