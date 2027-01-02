# Mimari

## Genel bakış

SkuldSight SOC, **katmanlı bir Chrome MV3 extension mimarisi** kullanır. UI yüzeyleri (popup, options, content script) doğrudan dış API'lere erişmez; tüm ağ istekleri ve API key erişimi **background service worker** üzerinden yapılır.

```mermaid
flowchart TB
  subgraph ui [UI Katmani]
    Popup[popup_sidepanel]
    Options[options]
    Content[content_script]
  end
  subgraph msg [Messaging]
    Protocol[messaging_protocol]
    PortProto[port_protocol]
  end
  subgraph sharedLayer [Shared ChromeFree]
    Catalog[integrations_catalog]
    SharedScan[shared_scan]
    Summary[shared_summary]
  end
  subgraph bg [Background]
    Bootstrap[background_bootstrap]
    Handlers[background_handlers]
    Scan[services_scan]
    Feeds[services_feeds]
    Integrations[services_integrations]
    HttpClient[http_client]
    RL[rate_limiter]
    Storage[chrome_storage_local]
  end
  subgraph core [ChromeFree Core]
    IoC[core_ioc_detect]
    Score[core_scoring_engine]
    Schemas[core_schemas]
  end
  subgraph ext [Dis Servisler]
    VT[VirusTotal]
    Abuse[AbuseIPDB]
    URLScan[URLScan_io]
    AbuseCh[abuse_ch_TF_UH_MB]
    OTX[AlienVault_OTX]
    RSS[RSS_Feeds]
    USOM[USOM_API]
  end
  Popup -->|sendMessage| Protocol
  Options -->|sendMessage| Protocol
  Protocol --> Handlers
  Content -->|port_vt_single| PortProto
  Popup -->|port_vt_batch| PortProto
  PortProto --> Handlers
  Content -.->|IPC sendToBackground| Handlers
  ui --> SharedScan
  ui --> Summary
  ui --> Catalog
  Bootstrap --> Handlers
  Handlers --> Scan
  Handlers --> Feeds
  Scan --> IoC
  Scan --> Score
  Scan --> RL
  Scan --> Integrations
  Scan --> SharedScan
  Integrations --> Catalog
  Integrations --> HttpClient
  Feeds --> HttpClient
  RL --> HttpClient
  HttpClient --> VT
  HttpClient --> Abuse
  HttpClient --> URLScan
  HttpClient --> AbuseCh
  HttpClient --> OTX
  HttpClient --> USOM
  Feeds --> RSS
  Feeds --> USOM
  Handlers --> Storage
  Scan --> Storage
```

> C4 as-is: UI talks to background via `messaging` (sendMessage) / port protocol; content uses IPC `sendToBackground` (not a module import). Integrations/feeds egress through `services/http-client` (+ rate-limiter). Catalog + `shared/scan` + summary are Chrome-free shared. External peers include abuse.ch (ThreatFox/URLhaus/MalwareBazaar) and OTX alongside VT/Abuse/URLScan/USOM.

## Bootstrap deseni

WXT entrypoint dosyaları ince tutulur; ağır mantık bootstrap modüllerine taşınır. Content ve popup **dynamic import** kullanır (bundle boyutu); background **statik side-effect import** ile handler kayıtlarını modül yüklenirken tamamlar.

### Background

```
src/entrypoints/background.ts
  └─ import('../background/bootstrap')   (statik side-effect)
       └─ background/bootstrap.ts → initBackground()
            └─ background/init.ts          (ince wiring — handler kayıtlarını çağırır)
                 └─ background/handlers/
                      ├─ messages.ts              (koordinatör — alt handler'ları kaydeder)
                      ├─ message-handler-registry.ts
                      ├─ scan-message-handlers.ts
                      ├─ feed-message-handlers.ts
                      ├─ history-message-handlers.ts
                      ├─ ports.ts
                      ├─ lifecycle.ts
                      ├─ alarms.ts
                      └─ context-menu.ts
```

`background/notifications.ts` — kuyruk bildirimleri (init tarafından bağlanır).

**Sağ tık taraması** (`handlers/context-menu.ts`):

- Seçim tam IOC değilse içindeki tek IOC taranır; birden fazlaysa istek gönderilmez (`errorMultipleIocs`).
- Yan panel modunda panel tıklama anında açılır. Mod menü öğesinin kimliğinde taşınır (`vt-check-ioc-panel`), çünkü storage beklenirse kullanıcı jesti kaybolabilir. Panel açılamazsa bildirim gösterilir.
- Seçimde IOC yoksa ve tek CVE varsa Heimdal sekmesinde detayı açılır; tarama yapılmaz.
- Bildirim IOC'yi ve genel kararı yazar; VT sayıları yalnız VT başarılıysa eklenir. Tıklanınca sonuç açılır.

### Content script

```
src/entrypoints/content.ts
  └─ defineContentScript (matches: https://*/*, runAt: document_idle, allFrames: true)
       └─ import('@/content/bootstrap')   (dynamic import)
            └─ content/index.ts
                 ├─ content/send-to-background.ts  (hafif BG proxy — @/messaging yasak)
                 ├─ content/page-ioc.ts            (ayar + mark risk/verdict)
                 ├─ content/content-scan.ts        (skip kuralları + re-export)
                 ├─ content/inline-scan.ts         (tek IoC tarama istemcisi)
                 ├─ content/observe.ts             (DOM gözlem + highlight kayıt)
                 ├─ content/observe-queue.ts       (mutation root re-queue)
                 ├─ content/own-ui.ts              (chip/panel ancestor skip)
                 ├─ content/highlight/             (CSS Highlight registry, marks, hover chip)
                 └─ content/panel/                 (sayfa-içi panel mount/render/events)
```

### Popup / side panel

```
src/entrypoints/popup/index.html + main.ts
  └─ ui/popup/init.ts                 (statik import; initPopup)
       └─ import('@/ui/popup/mount')  (dynamic hop — mountPopup)
            ├─ ui/popup/scan/         (tekil + batch; scan-lifecycle, port-client, single-scan)
            ├─ ui/popup/feeds/        (haber sekmesi, sekme geçişi)
            ├─ ui/popup/vulns/        (Heimdal sekmesi)
            ├─ ui/popup/state/        (tip + DOM ref + popupState; scanSessionId)
            └─ ui/popup/result/       (sonuç kartı + threat/cards; peer-shell + provenance-rail)

src/entrypoints/sidepanel.html
  └─ aynı popup/main.ts → init → dynamic mount (paylaşımlı UI)
```

### Options

```
src/entrypoints/options/index.html + main.ts
  └─ ui/options/mount.ts (+ mount-bindings.ts, mount-load-settings.ts)
       ├─ ui/options/tabs.ts              (Dashboard / Integrations / General / Copy summary / On-page IOC / News / Data; VT/Abuse/URLScan/USOM/abuse.ch/OTX/anahtarsız alt sekmeleri; hash deep link)
       ├─ ui/options/dashboard/           (React island: KPI, ECharts, event log, entegrasyon sağlığı; dönem karşılaştırması yalnız günlük önceki dönemin tamamını kapsıyorsa gösterilir, tüm zamanların sayaçları yalnız "Tümü" aralığında kullanılır)
       ├─ ui/options/integration-status.ts (VT/Abuse/URLScan bağlantı şeridi, kota, sekme uyarı rozeti)
       ├─ ui/options/onboarding.ts        (kurulum checklist; vtOptionsSetupDismissed)
       ├─ ui/options/form-dirty.ts        (kaydedilmemiş değişiklik takibi, sticky bar)
       ├─ ui/options/confirm-dialog.ts    (geçmiş temizleme onayı)
       └─ ui/options/settings/            (API key, preset, rate limit, UI modu, page-ioc-appearance, page-ioc-lists)
```

Sekme durumu `vtOptionsActiveTab` / `vtOptionsIntegrationTab` ile kalıcıdır; URL hash (`#analytics` = dashboard, `#integrations/vt`, `#copy-summary`, `#page-badges`, `#general`, …) paylaşılabilir derin bağlantı sağlar. Popup'tan `openOptions(hash?)` ile açılır.

## Modül sorumlulukları

| Dizin | Sorumluluk |
|-------|------------|
| `src/entrypoints/` | WXT giriş noktaları; manifest'e dönüşen ince wrapper'lar |
| `src/background/` | Service worker wiring: handler kaydı, port listener, bildirimler, context menu |
| `src/background/handlers/` | Mesaj/port/lifecycle handler'ları (`messages.ts`, `scan-message-handlers.ts`, `feed-message-handlers.ts`, `history-message-handlers.ts`, `message-handler-registry.ts`, `ports.ts`, `lifecycle.ts`, `alarms.ts`, `context-menu.ts`) |
| `src/core/` | Chrome API'siz mantık: IoC tespiti, Zod şemalar, Heimdall scoring |
| `src/core/schemas/` | Paylaşılan Zod şemaları (scan result, vb.) |
| `src/services/` | Tarama orchestrator, feed'ler, storage, rate limiter, entegrasyonlar |
| `src/services/scan/` | Orchestrator, preset runtime, reanalyze, peer fan-out |
| `src/services/feeds/` | RSS haberleri, News cache, auto-refresh alarm'ları (USOM incident = `kind: usom` kaynağı) |
| `src/services/vulns/` | Heimdal: istemci, push aboneliği, gelen kutusu, takip listesi (ADR-022) |
| `src/services/integrations/` | VT, AbuseIPDB, URLScan.io, USOM, abuse.ch (ThreatFox/URLhaus/MalwareBazaar), OTX, anahtarsız kaynaklar (InternetDB/hashlookup/SANS ISC/Layer3 Intel/Spamhaus) lookup |
| `src/services/integrations/vt/parse/` | VT yanıt ayrıştırma (stats, threat, relationships, …) |
| `src/messaging/` | Typed protocol, sender guards, port encode, content-settings broadcast |
| `src/services/http-client.ts` | Centralized HTTPS egress for integrations/feeds (ADR-018) |
| `src/shared/` | Preset, analytics, summary, UI yardımcıları (`ui-icons.ts`, `ui-toast.ts`), normalize |
| `src/shared/scan/` | Presentation wire, peer readers, port-session factories (public barrel `index.ts`) |
| `src/shared/integrations/` | Catalog + abuse.ch/urlscan shared helpers (Chrome-free) |
| `src/shared/storage-gateway.ts` | UI/messaging için ince `storageGet`/`storageSet` köprüsü |
| `src/i18n/` | EN + TR mesaj tabloları (`messages/en.ts`, `messages/tr.ts`) |
| `src/ui/` | Popup ve options DOM mantığı |
| `src/content/` | Sayfa IoC highlight, hover chip, tarama istemcisi, panel; BG iletişimi `send-to-background.ts` proxy üzerinden |
| `public/styles/` | CSS token'ları, paylaşılan yüzey/durum stilleri (`shared/soc-tokens.css`, `shared/states.css`) |

## Merkezi runtime hub'ları

| Dosya | Rol |
|-------|-----|
| `src/background/handlers/messages.ts` | `onMessage` handler koordinatörü — scan/feed/history alt modüllerini kaydeder |
| `src/background/handlers/message-handler-registry.ts` | Handler kayıt yardımcısı |
| `src/background/handlers/scan-message-handlers.ts` | Tarama ile ilgili mesaj handler'ları |
| `src/background/handlers/feed-message-handlers.ts` | Feed mesaj handler'ları |
| `src/background/handlers/history-message-handlers.ts` | Geçmiş mesaj handler'ları |
| `src/background/handlers/ports.ts` | `onConnect` port dinleyicisi (vt-single, vt-batch) |
| `src/services/scan/with-side-effects.ts` | Kaynak bazlı kuyruk + persist (partial fire-and-forget; final history) |
| `src/ui/popup/result/threat/peer-shell.ts` | Peer ızgara kabuğu + tek detay paneli |
| `src/ui/popup/result/threat/peer-grid-group.ts` | Peer bucket gruplama (hostile/error/pending/clean) |
| `src/ui/popup/result/threat/provenance-rail.ts` | Kaynak uyum satırı |
| `src/services/scan/` | Peer fan-out orchestrator, compose, presets, cache, Heimdall stub |
| `src/services/feeds/` | RSS haberleri, News cache (USOM incident dahil), auto-refresh alarm'ları |
| `src/services/storage.ts` | Typed storage, API key okuma/TTL, content settings |
| `src/messaging/protocol.ts` | `ProtocolMap`, Zod şemalar, `sendMessage` / `onMessage` |
| `src/messaging/sender-guards.ts` | Trust matrisi, port allowlist, payload limitleri |

## Tarama akışı (tekil IoC — per-peer streaming)

1. UI veya content script, `vt-single` port üzerinden `SCAN_SINGLE` mesajı gönderir.
2. `background/handlers/ports.ts` göndereni doğrular (`canConnectPort`, `isValidSingleScanMessage`); content için rate limit `isTrustedContentSender` ile.
3. Port `onDisconnect` → `AbortController.abort()`; `signal` orchestrator / peer lookup'lara iletilir.
4. Popup taramaları `bypassCache` ile in-memory scan cache'i atlar; UI `scanSessionId` + `scan-lifecycle.cancelInFlightScans` stale sonuçları yok sayar.
5. `handleScanInputStreaming` → `runScanPreparedStreaming` → `detectIoc()` ile IoC türü belirlenir.
6. Private IP guard: `assertPublicRoutableIp()` (IP türünde, ilgili peer içinde).
7. Rate limiter kuyruğuna alınır (`contentScanQueue` | `uiScanQueue` — kaynak şeridine göre; batch ayrı).
8. **Streaming fan-out:** enabled tüm peer'lar (`phase: 'all'`) paralel başlar (`runPeerLookupsStreaming`). Her peer bitince:
   - Sıralı `mergeScanResults` (mergeChain); notify/persist ayrı zincirde (yavaş persist sonraki merge'ü bloklamaz)
   - `composePresentation` (+ `pendingPeers` için status=`pending` kartlar)
   - Port: `SCAN_RESULT` `phase: 'partial'` + `pendingPeers` / `asyncPeersPending`
   - Storage: `persistContextScanResult` (content/popup → açık side panel senkronu; history yok; fire-and-forget)
9. Son peer (veya cache hit): `phase: 'final'`, cache yazılır, history/analytics + `vtScanEvents` `persistFinalScanResult` (batch: ports `appendScanEvents`).

Tarama cache anahtarı IOC türü/değeri, normalize preset'in altı alanı, URL gizlilik
snapshot'ı, skip/enable haritaları, polling ve async kapsamını içerir. URL gizlilik
kapalıyken query/fragment anahtara da alınmaz; sağlayıcılara giden hedef esas alınır.
`cache-invalidation.ts`, provider/preset/gizlilik/key/TTL ayar değişikliklerinde
SW cache'ini temizler ve mevcut `SCAN_CACHE_CLEARED` bildirimiyle content cache'ini
geçersiz kılar. Generation kontrolü, temizlemeden önce başlayan bir taramanın geç
tamamlanarak eski sonucu yeni cache'e yazmasını engeller. URL politikası aynı
snapshot ile cache ve provider ayarlarına taşınır; Phase B anahtarı ağ isteğinden
önce yakalanır.
10. Side panel / popup: ilk `partial`/`final` → `renderResult()` (kart görünür); sonraki partial'lar kartı yerinde günceller. VT, ilişki/MITRE istekleri bitmeden kararını erken `partial` ile yayınlar.
11. Content highlight: aynı port sözleşmesi → inline panel; partial'lar `CONTEXT_SCAN_RESULT_KEY` ile side panel'e yansır.

```mermaid
sequenceDiagram
  participant UI as SidePanel_or_Chip
  participant Port as vt_single
  participant BG as StreamingFanOut
  participant Store as ContextStorage

  UI->>Port: SCAN_SINGLE
  Port->>BG: handleScanInputStreaming
  par PeerLookups
    BG-->>Port: SCAN_RESULT phase=partial pendingPeers
    Port-->>UI: renderResult first card
    BG->>Store: persistPartial
    Store-->>UI: storage.onChanged re-render
  end
  BG-->>Port: SCAN_RESULT phase=final
  Port-->>UI: final render
  BG->>Store: persistFinal plus history
```

> Not: Batch (`vt-batch`) ve context-menu de **streaming core** kullanır (`handleScanInputStreaming`). Batch satırları partial'ı yok sayar (final only) ve USOM dahil bütün açık kaynakları sorar. Reanalyze = sync-only `scanIoc` + `skipAsyncPeers` (non-streaming Phase B 2026-12-20'de kaldırıldı; ADR-011). Wire DTO: `services/scan/wire.ts` (`toRunResult` / `toWireScanPayload`). Peer hang bulkhead: `PEER_LOOKUP_TIMEOUT_MS` (45s Abuse/USOM) + `VT_PEER_LOOKUP_TIMEOUT_MS` (180s VT poll); client Phase-B `PHASE_B_TIMEOUT_MS = max(PEER, VT)` (180s) — [`src/shared/scan/timeouts.ts`](../src/shared/scan/timeouts.ts). Timeout matrisi: [`MESAJLASMA.md`](./MESAJLASMA.md).


## Batch tarama akışı

1. Popup/options `vt-batch` portunu açar (content script batch yapamaz).
2. `SCAN_BATCH` mesajı satır listesi taşır (max 250 satır, satır başına 4096 karakter).
3. Her satır için scan pipeline `bypassCache` + satır `signal` ile çalışır; disconnect abort eder.
4. Sonuçlar `BATCH_LINE` / `BATCH_DONE` / `BATCH_ERROR` ile port'a iletilir. Satır gelmeyen sürede `BATCH_WAIT` taramanın sürdüğünü bildirir.
5. VirusTotal hız sınırında (429) liste bekletilir; kota bittiyse tarama durur ve taranmayan satırlar giriş alanına döner.

## Feed akışı

- `GET_NEWS` / `REFRESH_NEWS` — RSS cache + auto-refresh alarm
- News auto-refresh alarm merges catalog sources (RSS + USOM adapter)
- Cache TTL ve endpoint URL'leri `services/feeds/` alt modülleri içinde

## Heimdal zafiyet takibi

`heimdal-eye.site` zafiyet takibi, aşağıdaki **Heimdall** puanlama iskeletinden ayrı bir şeydir; kodda adı `vulns`'tır ([ADR-022](./adr/022-heimdal-vulns-tab.md)).

- Kullanıcı "Başla" diyene kadar hiç istek gitmez; istemci her istekten önce bunu denetler.
- Web Push olayı service worker'da karşılanır, gelen kutusuna yazılır, `chrome.notifications` ile gösterilir. Dinleyiciler ilk `await`'ten önce kaydedilir.
- Bildirime tıklama ve sağ tık, isteği `skuldsightOpenVuln` oturum anahtarına yazar; açılan ya da açık olan panel onu bir kez tüketir.
- Takip listesi doluyken saatte bir alarm çalışır; seviye yükselmesi, KEV'e giriş ve KEV yama tarihi bildirilir.
- CVE taranabilir bir gösterge (`ContentIocKind`) değildir: sayfada ayrı bir işaret türü (`MarkKind`), sayfa toplamada ayrı bir alandır (`cves`). Bu yüzden tarama hattına giremez.
- Sayfadaki CVE'ler yalnızca sayfa işaretleme ve Heimdal açıkken işaretlenir; seviye tıklayınca sorulur (`content/cve-card.ts`). Sayfa sekmesi de satıra basılınca sorar.
- Haberlerdeki CVE'lerin seviyesi, Haberler sekmesi açıkken kendiliğinden sorulur: listenin ilk 30 CVE'si, 10 dakika önbellekle.
- Heimdal IOC kararına etki etmez ve entegrasyon kataloğunda yer almaz.

## Heimdall scoring

VT/Abuse `threatLevel` değerleri korunur. **Heimdall** birleşik verdict katmanı şu an **gizli stub**tur (Options sekmesi ve popup kartı yok):

- Motor API: `src/core/scoring/engine.ts` — `scoreIoc` stub `{ score: 0, level: 'clean', reasons: [] }`
- İskelet: `types.ts`, `weights.ts`, `rules.ts` (`rules: []`), sinyal birleştirici `src/shared/heimdall/signals.ts`
- `isHeimdallEnabled` ≡ `false`; `wireCustomVerdict` / backfill `customVerdict` yazmaz
- Motor bağlanana kadar UI yüzeyi yok; kod iskeleti ileride wiring için durur

## Entegrasyon plugin deseni

**Peer fan-out:** her sağlayıcı `lookup` ile bağımsız çalışır; orchestrator birleştirir. Detay: [ENTEGRASYONLAR.md](./ENTEGRASYONLAR.md).

**Çoklu peer özet tehdit:** `composePresentation` sonrası hero/kopya özeti için kanonik aggregate `shared/scan/aggregate-threat` (`aggregateThreatFromPeers`); UI açık panel politikası ayrı, skor yeniden hesaplamaz — [ADR-019](./adr/019-aggregate-threat-policy.md).

- Catalog (Chrome-free meta): `src/shared/integrations/catalog.ts`
- Runtime registry: `src/services/integrations/registry.ts` + `*/plugin.ts`
- Sonuç: `src/services/scan/result.ts` (`byIntegration`) + legacy `payload.ts`
- CSP / host_permissions: `wxt.config.ts` ← catalog origins

> Not: USOM **incident** indeksi (`/api/incident/index`) entegrasyon değil; News kataloğu kaynağıdır (`services/feeds/news/`).

## Rate limiting

**Entegrasyon bazlı rate limit** kullanılır:

| Entegrasyon | Varsayılan | Açıklama |
|-------------|------------|----------|
| `vt` | enabled, 16s interval | VirusTotal throttle (public ~4/min) |
| `abuse` | disabled, 5s interval | AbuseIPDB (etkinleştirilince) |
| `urlscan` | enabled, 2s interval | URLScan.io historical search + kullanıcı onaylı unlisted submit/poll |
| `usom` | enabled, 3s interval | SGB/USOM (~20/dk pratik) |
| `threatfox` | enabled, 3s interval | abuse.ch ThreatFox (ortak Auth-Key) |
| `urlhaus` | enabled, 3s interval | abuse.ch URLhaus (ortak Auth-Key) |
| `malwarebazaar` | enabled, 3s interval | abuse.ch MalwareBazaar (ortak Auth-Key) |
| `otx` | enabled, 3s interval | AlienVault OTX pulse context |
| `internetdb`, `hashlookup`, `dshield`, `layer3intel`, `spamhaus` | enabled, 1s interval | Anahtarsız kaynaklar |

Yapılandırma: Options → Integrations → ilgili peer sekmesi (rate limit kartı). Storage anahtarı: `integrationRateLimits`.

## i18n

Tüm kullanıcıya görünen string'ler `src/i18n/messages/en.ts` ve `src/i18n/messages/tr.ts` içinde tanımlanır; `messages/index.ts` birleşik tabloyu export eder. Yeni UI metni eklerken her iki dil zorunludur. `MessageKey` union tipi compile-time typo yakalamayı destekler.

## Chrome-free core (test edilebilirlik)

`src/core/` altındaki modüller Chrome API import etmez; Vitest ile doğrudan unit test edilir:

- `core/ioc/detect.ts` — Regex tabanlı IoC tespiti, private IP kontrolü
- `core/scoring/engine.ts` — Heimdall motoru
- `core/schemas/scan-result.ts` — Zod scan result şeması

`npm test` — birim testler; `npm run test:coverage` — eşikler tümü kapsamaz, dosya/dizin bazlı ve değişkendir (bkz. `vitest.config.ts` → `coverage.thresholds`): `src/core/**` %40, `src/services/rate-limiter/**` %70, seçili scan/VT-parse dosyaları %50–95. `services/`'in geri kalanı için blanket bir eşik yoktur.

## İlgili dokümanlar

- Mesaj protokolü: [MESAJLASMA.md](./MESAJLASMA.md)
- Depolama: [DEPOLAMA.md](./DEPOLAMA.md)
- Güvenlik sınırları: [GUVENLIK.md](./GUVENLIK.md)
