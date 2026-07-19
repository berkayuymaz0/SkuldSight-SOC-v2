# SkuldSight SOC — Kod Denetim ve Mimari Analiz Raporu

> Sürüm: `2.0.2` · Denetim tarihi: 2026-07-19 · Kapsam: `src/**` tüm katmanlar
> Yöntem: Statik kod analizi (fonksiyon/dosya bazlı), veri akışı takibi, katman sınırı doğrulaması, SOLID/güvenlik/performans incelemesi.
>
> **Durum notu (2026-07-20):** Gövde tarihsel denetim anını yansıtır. Kapanan maddeler için güncel kaynak **§3. kontrol özeti**’dir; orada FIXED işaretli bulgular gövdede hâlâ “açık” gibi görünebilir — bilinçli tarihsel kayıt.

---

## 0. Yönetici Özeti (TL;DR)

**SkuldSight SOC**, VirusTotal / AbuseIPDB / USOM üzerinden IP, domain, URL ve hash tarayan; sayfa içi IoC vurgulama ve haber akışı sağlayan bir **Chrome MV3 (WXT)** eklentisidir. Kod tabanı **çoğunlukla olgun ve iyi katmanlanmış** bir "layered + plugin registry" mimarisine sahiptir; tipli mesajlaşma, sender-guard güven matrisi, port bazlı abort ve Chrome-free test edilebilir çekirdek gibi güçlü yanları vardır.

Ancak denetim, mimarinin **yarım kalmış bir göç (migration) sürecinde** olduğunu gösteriyor: kanonik `ScanResult` + eski (legacy) `ScanPayload` modeli yan yana yaşıyor, iki paralel "async peer" tasarımı var (biri ölü kod), ve `core → shared`, `entegrasyon → scan`, `options → content` gibi **ters/yasak bağımlılıklar** dokümante edilen katman kurallarını ihlal ediyor.

En kritik bulgular:

| # | Bulgu | Ciddiyet | Konum |
|---|-------|----------|-------|
| G1 | VT IP taramasında private/reserved IP guard'ı yok (SSRF/veri sızıntısı asimetrisi) | **Yüksek** | `vt/lookup.ts:50` |
| G2 | VT API anahtarı URL path'inde taşınıyor (log/proxy sızıntı riski) | **Yüksek** | `vt/vt.ts:223,260` |
| G3 | İçerik paneli `innerHTML` ile üretiliyor; escape tek dosyada yoğunlaşmış | **Orta-Yüksek** | `content/inline-scan.ts`, `panel/render.ts` |
| A1 | Heimdall skorlama motoru tamamen stub; ~220 LOC iskelet + kullanıcıya açık toggle ama sıfır davranış | **Orta** | `core/scoring/*`, `shared/heimdall/*` |
| A2 | ~~İki paralel async-peer tasarımı; `runAsyncPeerLookups` ölü kod~~ | **FIXED** (§3) | Port Phase B + `completeAsyncScanPeers` |
| A3 | Scan cache anahtarı eksik (enable map, tüm skipIntegrationIds yok) → yanlış cache isabeti | **Orta** | `scan/scan-cache.ts` |
| M1 | Katman ihlalleri: `core→shared`, `entegrasyon→scan`, `options→content` | **Orta** | çeşitli |

**Genel karar:** Sistem **baştan yazılmamalı**. Hedefli **refactor** ve birkaç modülde **yerel redesign** ile teknik borç kapatılabilir. Radikal yeniden tasarım gereken tek gerçek aday, çift veri modeli (legacy `ScanPayload`) ve çift async pipeline'ın birleştirilmesidir.

---

## 1. Genel Mimari Değerlendirme

### 1.1 Teşhis edilen mimari desen

Proje, klasik bir **Katmanlı Mimari (Layered Architecture)** üzerine **Plugin Registry** ve **Message Bus** desenlerini birleştirir:

```mermaid
flowchart TB
  subgraph ui [UI Katmani - vanilla TS]
    Popup[popup_sidepanel]
    Options[options]
    Content[content_script]
  end
  subgraph msg [Messaging - tipli sinir]
    Protocol[protocol_ProtocolMap]
    Guards[sender_guards]
  end
  subgraph bg [Background - service worker]
    Handlers[handlers]
    Ports[ports]
  end
  subgraph svc [Services]
    Scan[scan_orchestrator]
    Integrations[integrations_registry]
    RL[rate_limiter]
    Feeds[feeds]
    Storage[storage]
  end
  subgraph core [Chrome-free Core]
    IoC[ioc_detect]
    Score[scoring_engine_STUB]
    Schemas[schemas_zod]
  end
  Popup -->|sendMessage / port| Protocol
  Content -->|send-to-background| Protocol
  Options -->|sendMessage| Protocol
  Protocol --> Guards --> Handlers
  Handlers --> Ports
  Handlers --> Scan
  Scan --> Integrations --> RL
  Scan --> IoC
  Scan --> Score
  Handlers --> Feeds
  Handlers --> Storage
  Scan -.->|ters bagimlilik| Integrations
```

### 1.2 Güçlü yönler

- **Tipli mesaj protokolü:** `@webext-core/messaging` üzerine kurulu `ProtocolMap` (`messaging/protocol.ts:207`), 14 mesaj tipi için compile-time tamlık (`payloadSchemas satisfies Record<...>`) ve Zod payload doğrulaması.
- **Güçlü güven modeli:** `sender-guards.ts` içindeki `MESSAGE_CONTEXT_MATRIX` (L23) ve `canConnectPort` (L102) ile content/popup/options ayrımı; cross-extension spoofing `sender.id === chrome.runtime.id` ile engelli. İçerik `source` alanına güvenilmiyor, rate-limit `isTrustedContentSender` ile belirleniyor.
- **Chrome-free çekirdek:** `core/ioc/` ve `core/schemas/` Chrome API'siz, Vitest ile doğrudan test edilebilir. IoC tespit/çıkarım katmanı (`detect.ts`, `extract/*`, `validate/*`) **üretime hazır** ve iyi test kapsamına sahip.
- **Plugin registry deseni:** Entegrasyonlar `*/plugin.ts` ile kendini kaydediyor (`integrations/registry.ts`), yeni sağlayıcı ekleme büyük ölçüde katalog + plugin ile mümkün.
- **Abort/cancellation:** Port `onDisconnect` → `AbortController.abort()` → `signal` orchestrator/VT/Abuse'a iletiliyor; `runScanWithSideEffects` abort'ta history/analytics atlıyor.
- **Partial-failure toleransı:** Fan-out `Promise.allSettled` ile çalışıyor; feed katmanı per-source stale fallback + in-flight coalescing içeriyor.
- **i18n olgunluğu:** EN/TR **660/660 anahtar paritesi**; `MessageKey` union ile compile-time typo yakalama.
- **Güvenlik hijyeni:** API anahtarları için 14 günlük TTL + otomatik temizleme; `getContentSettings()` sadece `CONTENT_SETTINGS_KEYS` döndürüyor (sır sızdırmıyor); RSS için `assertCatalogFeedUrl` allowlist.

### 1.3 Zayıf yönler

- **Yarım kalmış model göçü:** Aynı veri üç biçimde yaşıyor — kanonik `ScanResult.byIntegration` (`scan/result.ts`), eski düz `ScanPayload` (`scan/payload.ts:151`, `[key: string]: unknown` index imzasıyla) ve sunum `ScanPresentation` (`compose.ts`). `to/fromLegacyScanPayload` round-trip'i cache okuma/yazmada bile sürüyor.
- **Ters/yasak bağımlılıklar:** `core → shared` (IoC validate katmanı), `entegrasyon → scan` (`integrations/types.ts:4`), `options → content` (`page-ioc-lists.ts`) katman dokümanı `docs/MODUL_SINIRLARI.md` ile çelişiyor.
- **Ölü/spekülatif kod:** Heimdall skorlama motoru komple stub (`scoreIoc` sabit `{score:0}`); `runAsyncPeerLookups` hiç çağrılmıyor; `protocol.ts` içinde `enrichAbuseForIp*`/`enrichUsom*` yetim şemalar.
- **God dosyalar:** `content/observe.ts` (~658 LOC), `options/mount-bindings.ts` (~595), `popup/result/render-card.ts` (~443), `services/analytics.ts` (~367), `vt/lookup.ts` `lookupVt` (~130 LOC tek fonksiyon).
- **Doğrulama asimetrisi:** Payload'lar Zod ile doğrulanıyor ama **yanıtlar ve broadcast'ler doğrulanmıyor**; feed cache "yazarken güven, okurken doğrulama yok" modeliyle çalışıyor.
- **Çift throttle:** Global scan kuyruğu (concurrency 1) + entegrasyon bazlı throttle; batch taramada farklı API'lere giden istekler gereksiz yere birbirini bekliyor.

---

## 2. Detaylı İşlev ve Bileşen Haritası

### 2.1 Modül sorumluluk tablosu

| Katman / Dizin | Sorumluluk | Kilit dosyalar |
|----------------|------------|----------------|
| `entrypoints/` | WXT giriş noktaları (ince wrapper) | `background.ts`, `content.ts`, `popup/main.ts`, `options/main.ts` |
| `background/` | SW wiring: init, handler kaydı, bildirim | `init.ts` (`initBackground`), `bootstrap.ts` |
| `background/handlers/` | Mesaj/port/lifecycle yönlendirme | `messages.ts`, `ports.ts`, `scan/feed/history-message-handlers.ts` |
| `messaging/` | Tipli protokol, sender guard, broadcast | `protocol.ts`, `sender-guards.ts`, `broadcast.ts` |
| `services/scan/` | Tarama orchestrator, fan-out, compose, cache | `orchestrator.ts`, `fan-out.ts`, `compose.ts`, `payload.ts`, `scan-cache.ts` |
| `services/integrations/` | VT/Abuse/USOM lookup + registry | `registry.ts`, `vt/*`, `abuse/*`, `usom/*` |
| `services/rate-limiter/` | PQueue throttle + scan queue | `registry.ts`, `scan-queue.ts`, `configs.ts` |
| `services/feeds/` | RSS + USOM haber akışı, cache, alarm | `rss.ts`, `cache.ts`, `alarms.ts`, `news/*` |
| `core/ioc/` | Regex tabanlı IoC tespit/çıkarım/doğrulama | `detect.ts`, `extract/*`, `validate/*`, `normalize.ts` |
| `core/scoring/` | Heimdall motoru **(STUB)** | `engine.ts`, `rules.ts`, `weights.ts` |
| `core/schemas/` | Zod şemaları | `scan-result.ts`, `ui-scan-payload.ts`, `feeds.ts` |
| `shared/` | Preset, summary, threat-level, heimdall flag, storage gateway | `threat-level.ts`, `summary/*`, `heimdall/*`, `core.ts` |
| `ui/popup/` | Popup + sidepanel DOM | `mount.ts`, `state/*`, `scan/*`, `result/*` |
| `ui/options/` | Sekmeli ayarlar + analytics | `mount-bindings.ts`, `tabs.ts`, `settings/*`, `analytics/*` |
| `content/` | Sayfa IoC highlight, hover chip, panel | `observe.ts`, `highlight/*`, `panel/*`, `inline-scan.ts` |
| `i18n/` | EN + TR mesaj tabloları | `messages/en.ts`, `messages/tr.ts` |

### 2.2 Tekil tarama veri akışı (Phase A — bloklayıcı)

```mermaid
flowchart TD
  A["UI/content: vt-single port + SCAN_SINGLE"] --> B["ports.ts: canConnectPort + isValidSingleScanMessage"]
  B --> C["messages.ts: runScanWithSideEffects"]
  C --> D["orchestrator.ts: handleScanInput -> runScanPrepared"]
  D --> E["core/ioc/detect.ts: detectIoc"]
  E --> F["rate-limiter/scan-queue.ts: enqueueScan (PQueue conc=1)"]
  F --> G["orchestrator.ts: scanIoc"]
  G --> H{"scan-cache hit?"}
  H -->|evet| I["fromLegacyScanPayload + composePresentation"]
  H -->|hayir| J["fan-out.ts: runPeerLookups(phase=sync)"]
  J --> K["Promise.allSettled: VT + Abuse lookup"]
  K --> L["VT: throttle('vt') + vtFetch"]
  K --> M["Abuse: throttle('abuse') + assertPublicRoutableIp"]
  J --> N["result.ts: mergeIntegrationLookups"]
  N --> O["compose.ts: composeAggregateThreat + toLegacyScanPayload"]
  O --> P["scan-cache.ts: setCachedScanResult"]
  P --> Q["port: SCAN_RESULT phase=sync|final"]
  Q --> R["ports.ts: completeAsyncScanPeers (USOM Phase B)"]
```

**Kritik gözlem (tarihsel — FIXED §3):** Eski tasarımda USOM popup `async-slots` + `RUN_INTEGRATION_LOOKUP` ile baypas ediliyordu. Güncel akış: SW port `deferAsyncPeers` → Phase A sync → `needsAsyncPeerPhase` → `completeAsyncScanPeers` / `runAsyncPeerLookups` → `SCAN_RESULT phase=final`.

### 2.3 Mesaj yaşam döngüsü (sendMessage)

```mermaid
sequenceDiagram
  participant C as Popup/Options/Content
  participant BG as onMessage
  participant G as guardMessageSender
  participant Z as parseMessagePayload (Zod)
  participant H as Domain handler
  C->>BG: sendMessage(type, data)
  BG->>G: isTrustedRuntimeSender + MESSAGE_CONTEXT_MATRIX
  alt yetkisiz
    G-->>C: { ok:false, error }
  else izinli
    G->>Z: payloadSchemas[type].parse(data)
    alt ZodError
      Z-->>C: seri hata (yakalanmiyor)
    else gecerli
      Z->>H: handler(data, sender)
      H-->>C: tipli yanit (RUNTIME dogrulama YOK)
    end
  end
```

---

## 3. Kritik Tasarım Hataları ve Düzeltme Noktaları

Aşağıdaki bulgular dosya/fonksiyon bazlı, ciddiyet etiketli listelenmiştir.

### 3.1 Güvenlik (öncelik)

**[G1 — Yüksek] VT IP taramasında private-IP guard yok.**
`fetchIp` (`services/integrations/vt/lookup.ts:50`) doğrudan `/ip_addresses/${ip}` isteği atıyor; Abuse tarafında var olan `assertPublicRoutableIp` (`abuse/lookup.ts` içinde) VT yolunda **yok**. Sonuç: `10.0.0.1`, `192.168.x.x`, link-local gibi dahili adresler harici VT API'sine gönderilir. Bu hem tutarsız politika (Abuse yapılandırılmış hata döner, VT dışarı sızdırır) hem de dahili ağ topolojisi sızıntısı riskidir.
*Düzeltme:* `fetchIp` başına `assertPublicRoutableIp(ip)` ekleyin (Abuse ile simetri).

**[G2 — Yüksek] API anahtarı URL path'inde.**
`vt/vt.ts:223` ve `:260`:
```
const url = `${VT_API}/users/${encodeURIComponent(key)}`;
```
Anahtar hem `x-apikey` header'ında hem URL path'inde. URL'ler proxy log'larında, crash raporlarında ve `chrome://net-internals` içinde görünebilir. Anahtar **yalnızca header'da** taşınmalı; test/quota çağrıları `/users/me` gibi kimlik-serbest uç noktalara alınmalı.

**[G3 — Orta-Yüksek] İçerik paneli `innerHTML` + tek noktada escape.**
`content/inline-scan.ts` (L59, L81, L110, L135, L141) panel içeriğini `panel.innerHTML = panelHtml*()` ile basıyor. Escape `panel/render.ts` içindeki `escapePanelHtml()` ve `sanitize*Url` ile yapılıyor, ama tek dosyada yoğunlaşmış — yeni bir alan escape'siz eklenirse **XSS** doğar. Popup tarafı ise `textContent` kullanıyor (yapısal olarak güvenli). Bu, kod tabanındaki en büyük saldırı yüzeyi.
*Düzeltme:* Paneli DOM API'lerine (`createElement`/`textContent`) taşıyın veya zorunlu auto-escape yapan tek bir güvenli template helper'ı kullanın.

**[G4 — Düşük-Orta] Broadcast alıcıda doğrulanmıyor.**
`content/index.ts:38-49` gelen `CONTENT_SETTINGS_UPDATED` mesajını şema kontrolü olmadan kabul ediyor; `contentSettingsUpdatedMessageSchema` tanımlı ama kullanılmıyor. `SCAN_CACHE_CLEARED` için hiç şema yok.

**[G5 — Düşük] USOM URL eşleşmesi substring karşılaştırması.**
`usom/lookup.ts:154` `hay.includes(needle)` kısmi domain eşleşmelerinde false-positive üretebilir.

### 3.2 Hata yönetimi

**[H1 — Orta] Yakalanmayan SW rejection.** `background/bootstrap.ts:6` `void initBackground()` — `.catch()` yok; `onExtensionReady()` hatası unhandled rejection olur.
**[H2 — Orta] Zod hatası tutarsız.** `registerMessageHandler` (`message-handler-registry.ts:47`) `parseMessagePayload`'ı try/catch'e almıyor; yetkisiz durum `{ok:false}` dönerken payload hatası exception olarak sızıyor — istemci sözleşmesi tutarsız.
**[H3 — Orta] `RUN_INTEGRATION_LOOKUP` abort'suz.** `scan-message-handlers.ts:84` lookup'ı `signal` olmadan çağırıyor; popup yeni tarama başlatınca uçuştaki USOM isteği iptal edilemiyor. Ayrıca `async-slots.ts:148` içinde `catch {}` hata sebebini gizliyor (3 deneme USOM'u dövebilir).
**[H4 — Orta] Sessiz UI hataları.** `batch-history.ts:145` boş catch; recent/batch history yüklemesi hata verirse kullanıcıya geri bildirim yok, liste boş/eski kalır.
**[H5 — Düşük] `fetchWithRetry` AbortSignal yok.** `http-client.ts:86` `sleep(waitMs)` sinyali dinlemiyor — bugün kullanılmıyor ama tehlikeli/ölü API.
**[H6 — Düşük] Feed cache doğrulaması yok.** `rss.ts:148,218` bozuk cache'i `FeedItem[]` olarak cast ediyor; `feedItemSchema`/`newsFeedResponseSchema` hiçbir yerde `.parse()` edilmiyor.

### 3.3 Katman ihlalleri (kod kokusu)

**[M1] `core → shared` (yasak).** `core/ioc/validate/url.ts:3`, `validate/file.ts:3`, `extract/collect-ranges.ts:4`, `extract/url.ts:3`, `extract/file.ts:3` → `shared/text-ranges.ts`'den `findUrlsInText`, `findFileHashesInText`, `overlapsAny` import ediyor. Doküman (`MODUL_SINIRLARI.md:38`) core'un yalnızca npm + core import etmesini şart koşuyor.
**[M2] `entegrasyon → scan` (ters bağımlılık).** `integrations/types.ts:4`, `vt/lookup.ts:16`, `abuse/lookup.ts:6`, `usom/lookup.ts:9` → `@/services/scan/*`. Entegrasyonlar nötr bir sözleşmeye bağlı olmalı; scan onlara bağlanmalı, tersi değil.
**[M3] `options → content` (yasak).** `options/settings/page-ioc-lists.ts:3` ve `page-ioc-appearance.ts:3` → `@/content/page-ioc-*`. Ortak normalize mantığı `shared/`'a taşınmalı.
**[M4] `compose → VT'ye özel`.** `compose.ts:4,110` `extractStats`'ı VT modülünden çekiyor; `composeAggregateThreat` (`compose.ts:65`) `vt`/`abuse`/`usom` ID'lerini hardcode ediyor — sunum katmanı entegrasyon-agnostik değil.
**[M5] `services/storage → messaging`.** `services/storage.ts:9` `CONTENT_SETTINGS_KEYS`'i `@/messaging/protocol`'den alıyor; depolama katmanı mesaj sözleşmesine bağımlı.

### 3.4 SOLID / kod kokuları

**[S1] SRP — `messages.ts` god file.** Hem handler kaydı (`registerMessageHandlers`) hem scan orchestration + side-effect (`runScanWithSideEffects`) hem public scan API (`handleScanInputWithSource`) aynı dosyada. Ports ve context-menu domain mantığı için bir "handler registry" dosyasına bağımlı.
**[S2] SRP — `vt/lookup.ts` `lookupVt` (~130 LOC).** Key kontrol + URL hazırlama + fetch + preset flag + enrich + relationship preview + MITRE + peerData şekillendirme + hata eşleme tek fonksiyonda.
**[S3] OCP.** Yeni peer eklemek `catalog.ts` + `plugin.ts` + `register-all.ts` + **`payload.ts` (`applyVtData`/`applyAbuseData`/`applyUsomData`)** + **`compose.ts` (`composeAggregateThreat`)** düzenlemesi gerektiriyor. Registry, legacy mapping'i ve threat aggregation'ı yönlendirmiyor.
**[S4] DRY.** `loadScanPresetProfile` `presets-runtime.ts:48` ve `abuse/abuse.ts:74`'te kopyalanmış; API key expiry deseni VT/Abuse'da neredeyse aynı; abuse skor→threat eşlemesi `shared/threat-level.ts:42` ve `heimdall/signals.ts:35`'te iki kez. En az **5 farklı threat-level aggregation** yolu mevcut.
**[S5] Zayıf tipler.** `ScanPayload` `[key: string]: unknown` (`payload.ts:171`) sessiz alan drift'ine izin veriyor; `historyEntrySchema = z.record(z.string(), z.unknown())` (`protocol.ts:111`) her şeyi kabul ediyor; `runIntegrationLookupPayloadSchema` `iocKind`/`integrationId` için enum yerine `z.string()`.

### 3.5 Performans / ölçeklenebilirlik

**[P1] Çift serileştirme.** Global scan kuyruğu (conc=1, `scan-queue.ts:5`) + entegrasyon throttle. Batch taramada VT ve Abuse farklı API'lere gitse de birbirini bekliyor.
**[P2] Eksik cache anahtarı.** `buildScanCacheKey` (`scan-cache.ts:17`) yalnızca kind/value/preset/skipExtras/**sadece abuse skip**/skipPolling/heimdall içeriyor; **tüm `skipIntegrationIds`, integration enable map, API key parmak izi yok** → yanlış cache isabeti mümkün.
**[P3] Legacy round-trip cache.** Cache legacy payload saklıyor (`orchestrator.ts:100`), okurken `fromLegacyScanPayload` (`:89`) ile geri çeviriyor — gereksiz dönüşüm + büyük entry (relationship preview vb.).
**[P4] Tekrarlı iş.** `loadScanPresetProfile` iki kez (orchestrator + VT lookup), `readEnabledMap` her fan-out'ta, `getPlugins()` filter + disabled synthesis'te iki kez.
**[P5] USOM throttle yok.** USOM lookup `fetchTextWithTimeout` kullanıyor, rate-limiter'a kayıtlı değil; `async-slots.ts` 3 denemeli retry USOM API'sini dövebilir. `DEFAULT_RATE_LIMITS`'e USOM eklenmeli.
**[P6] Bellek.** `contentScanTimestamps` Map (`sender-guards.ts:14`) kapanan tab ID'lerini hiç temizlemiyor (`tabs.onRemoved` yok) — uzun SW oturumunda küçük sızıntı.

---

## 4. Baştan Tasarlanması Gereken Radikal Değişiklikler

Aşağıdaki alanlar "temizlik" değil **yapısal redesign** gerektirir.

### 4.1 Çift veri modelinin emekliye ayrılması (legacy `ScanPayload`)

**Sorun:** `ScanResult` (kanonik) + `ScanPayload` (düz, `[key:string]:unknown`) + `ScanPresentation` üçlüsü; `to/fromLegacyScanPayload` her cache okuma/yazmada çalışıyor. Yeni peer, `payload.ts`'de elle `applyXData` yazmayı zorunlu kılıyor.

**Hedef mimari:** Tek kanonik model + plugin-güdümlü sunum.
```
IntegrationPlugin
  ├─ lookup(ctx): PeerLookupData      // { signals, detail }
  └─ toPresentation(detail): PeerCard // legacy applyXData yerine

ScanResult { byIntegration: Record<id, PeerLookupData> }  // TEK kaynak
  → composePresentation(result, catalog)  // hardcode ID yok
UI yalnızca ScanPresentation tüketir; ScanPayload silinir.
```
Cache kanonik `ScanResult` saklar, round-trip biter.

### 4.2 Tarama pipeline'ının birleştirilmesi (Phase A + Phase B)

**Durum (FIXED §3 / 2026-07-20):** Port yolu `completeAsyncScanPeers` + `runAsyncPeerLookups` kullanıyor; `async-slots` kaldırıldı. Kalan: history enrich için `RUN_INTEGRATION_LOOKUP` one-off API bilerek ayrı kalır.

### 4.3 Entegrasyon sözleşmesinin nötr katmana taşınması

**Sorun:** `entegrasyon → scan` ters bağımlılığı.
**Hedef:** `IntegrationLookupResult`, `PeerLookupData`, `LookupContext` tiplerini `core/integrations/` (Chrome-free) altına al. Entegrasyonlar bu sözleşmeyi implemente eder; scan onları yalnızca registry üzerinden tüketir. `LookupContext`'in VT'ye özel `skipExtras`/`skipPolling` alanları ISP gereği ayrıştırılır.

### 4.4 Heimdall: bitir ya da gizle

**Sorun:** ~220 LOC iskelet (`core/scoring/*` + `shared/heimdall/*`), `scoreIoc` sabit `{score:0}` dönüyor, `buildIntegrationSignals` (85 LOC, tam yazılmış) **hiç çağrılmıyor**, ama kullanıcıya açık toggle + cache partition + boş UI kartı var. Klasik YAGNI/spekülatif genellik.
**İki yol:**
- **(A) Bitir:** `scoreIoc`'u `DEFAULT_WEIGHTS` üzerinden ağırlıklı toplam olarak yaz; kuralları `vtThreatFromStats`+`abuseThreatFromScore`+`usomThreatFromCriticality`'den türet; `composePresentation` içinde `heimdallEnabled` iken `buildIntegrationSignals → scoreIoc → customVerdict` bağla; `heimdall/signals.ts`'deki kopya `abuseThreatFromScore`'u sil.
- **(B) Gizle:** Motor hazır olana dek toggle'ı kaldır/"preview" işaretle; kullanıcı beklentisi oluşturma.

### 4.5 HTTP istemci cephesi

**Sorun:** VT/Abuse/template istemcilerinde retry+throttle+key kalıbı kopyalanmış; anahtar URL'de.
**Hedef:** Plugin başına tek `IntegrationHttpClient` (retry + throttle + signal + header-only key injection). URL path'inde anahtar yasağı.

---

## 5. Önceliklendirilmiş Yol Haritası

Sıralama: **güvenlik → doğruluk → borç kapatma → yapısal redesign**. Her adım bağımsız PR olacak şekilde tasarlanmıştır (`docs/MODUL_SINIRLARI.md` PR kuralı: 400+ satır bölünür, davranış değişmezse `npm test && typecheck && build`).

### Aşama 0 — Güvenlik yamaları (küçük diff, yüksek değer)
1. **[G1]** `vt/lookup.ts` `fetchIp` başına `assertPublicRoutableIp` ekle.
2. **[G2]** VT anahtarını URL path'inden çıkar; `/users/me` + header-only'e geç (`vt/vt.ts:223,260`).
3. **[G4]** `content/index.ts` broadcast alıcısında `contentSettingsUpdatedMessageSchema.safeParse`.
4. **[H1]** `bootstrap.ts` `initBackground().catch(logBackgroundError)`.

### Aşama 1 — Doğruluk / hata yönetimi
5. **[A3/P2]** `buildScanCacheKey`'i tüm `skipIntegrationIds` + enable map hash ile genişlet; abuse-only varsayımını kaldır.
6. **[H2]** `registerMessageHandler`'da Zod'u try/catch'e al → `{ok:false, error:'invalid_payload'}`.
7. **[H3/P5]** `RUN_INTEGRATION_LOOKUP`'a IoC yeniden doğrulaması + `AbortSignal` + USOM throttle; `DEFAULT_RATE_LIMITS`'e USOM ekle.
8. **[H4]** Recent/batch history için error/empty/loading durumları.
9. **[H6]** Feed cache okuma/yazmada `feedItemSchema.safeParse`; bozuksa `clearNewsCache`.

### Aşama 2 — Katman borcu (refactor)
10. **[M1]** `findUrlsInText`/`findFileHashesInText`/`overlapsAny`'i `shared/text-ranges`'ten `core/ioc/text/`'e taşı.
11. **[M3]** `page-ioc-gate`/`page-ioc-prefs` normalize mantığını `shared/`'a taşı; options→content import'unu kes.
12. **[S4]** Defang ve threat-level eşlemelerini tekilleştir (tek `shared/threat-level` + `core/ioc/normalize`).
13. **[S1]** Scan side-effect'lerini `messages.ts`'den `services/scan/with-side-effects.ts`'e çıkar.
14. **[G3]** İçerik panelini DOM API / auto-escape helper'a taşı (XSS yüzeyi).

### Aşama 3 — Yapısal redesign
15. **[4.3]** Entegrasyon sözleşmesini `core/integrations/`'a taşı (ters bağımlılığı kır).
16. **[4.1]** Plugin-güdümlü legacy mapping + compose decoupling; `ScanPayload` emekliliği başlat.
17. **[4.2]** Phase A/B pipeline birleşimi; `runAsyncPeerLookups` ölü kodunu çöz.
18. **[4.4]** Heimdall'ı bitir veya gizle (ürün kararı).
19. **[4.5]** Ortak `IntegrationHttpClient` cephesi.

### Bağımlılık grafiği

```mermaid
flowchart LR
  G0["Asama 0: Guvenlik"] --> G1["Asama 1: Dogruluk"]
  G1 --> G2["Asama 2: Katman borcu"]
  G2 --> G3["Asama 3: Redesign"]
  M3["M3: page-ioc -> shared"] --> R41["4.1 legacy emeklilik"]
  M2c["4.3 entegrasyon sozlesmesi"] --> R41
  R41 --> R42["4.2 pipeline birlesimi"]
```

---

## Ek — Modül olgunluk matrisi

| Alan | Olgunluk | Aksiyon |
|------|----------|---------|
| IoC detect/extract/validate | Üretime hazır | Katman + defang tekilleştirme |
| Messaging + sender guards | Sağlam | Yanıt/broadcast doğrulama, god file bölme |
| Scan orchestrator/fan-out | Orta (göç halinde) | Cache anahtarı, pipeline birleşimi |
| Integrations (VT/Abuse/USOM) | Orta | Ters bağımlılık, HTTP cephesi, G1/G2 |
| Rate limiter | İyi | USOM ekle, çift throttle gözden geçir |
| Feeds/news | Sağlam fetch/merge | Cache şema doğrulama, entity decode dedupe |
| Heimdall scoring | Stub (~5 LOC mantık) | Bitir veya gizle |
| Zod şemaları | Kısmen dekoratif | Sınırlarda `.parse()` |
| UI popup/options | Üretime uygun | God file bölme, global state |
| Content panel | Kırılgan (innerHTML) | DOM API'ye taşı (XSS) |
| i18n | Mükemmel (660/660) | — |

---

## 3. kontrol özeti (standartlaşma)

Tarih: 2026-07-20 · Kaynak plan: Heimdall UI gizle (A) + `ScanPresentation` popup/content tam tüketim (C).

### Kapanan

| Madde | Sonuç |
|-------|--------|
| Docs truth (Phase B / peer fan-out / Heimdall options) | FIXED |
| Abuse kart görünürlüğü = USOM sözleşmesi (`shouldShowPeerCard`) | FIXED |
| Ölü shim/şema (`async-slots`, `enrich*`, `mergeUsomIntoScanPayload`) | FIXED |
| Zod flat tip `FlatScanResult`; `ScanPayload` sahipliği shared/legacy | FIXED |
| Heimdall UI (popup/sidepanel DOM + mount) gizlendi; motor stub kaldı | FIXED |
| `ScanPresentationView` wire + compose; port sync/final `presentation` | FIXED |
| Popup hydrate (`applyPresentationToFlatPayload`) + peer kart parity | FIXED |
| Content `presentation` / `peerSlots` + Abuse/USOM status-aware panel | FIXED |

Doğrulama: `typecheck` / `test` (227) / `lint` yeşil.

### Kalan (bilinçli)

| Madde | Not |
|-------|-----|
| Flat kill-date | History/CSV hâlâ `toLegacyScanPayload`; UI hydrate köprüsü bilinçli geçiş |
| Heimdall motor ürün kararı | `scoreIoc` / signals wiring yok; stub + gizli UI |
| God-file bölme | `observe.ts`, `mount-bindings.ts` — ayrı PR |

*Rapor sonu. 3. kontrol bölümü uygulama sonrası güncellenmiştir.*
