# Giriş

## Proje özeti

**SkuldSight SOC**, SOC analistleri için geliştirilmiş bir **Chrome Manifest V3 tarayıcı eklentisidir**. Tek bir IoC (IP, domain, URL, dosya hash) veya toplu (batch) listeler üzerinde tehdit istihbaratı sorgular; sayfa üzerinde IoC vurgusu (CSS Highlight + hover chip) gösterir; güvenlik haberlerini (RSS + USOM) sunar.

Sunucu tarafı yoktur; tüm iş mantığı tarayıcı içinde çalışır. Kaynak kodu **WXT + TypeScript** ile geliştirilir.

## Temel özellikler

| Özellik | Açıklama |
|---------|----------|
| Tekil tarama | Popup, side panel, context menu veya content script üzerinden IoC sorgusu |
| Batch tarama | Çok satırlı IoC listesi, kuyruk ve satır bazlı sonuç |
| On-page IoC | HTTPS sayfalarda CSS Highlight ile IoC vurgusu ve hover chip ile tarama |
| VirusTotal | Birincil tehdit istihbaratı kaynağı (v3 API) |
| AbuseIPDB | IP zenginleştirme (isteğe bağlı, API key gerekir) |
| URLScan.io | IP / domain / URL geçmiş tarama araması + kullanıcı onaylı `unlisted` scan submit/poll (isteğe bağlı, API key) |
| Haber feed'leri | Cyberscoop, BleepingComputer, The Hacker News, vb. |
| USOM | `siberguvenlik.gov.tr` — News kaynağı + tarama zenginleştirmesi |
| Heimdall scoring | Birleşik verdict katmanı (`customVerdict`; genişletilebilir) — **stub**: `isHeimdallEnabled()` şu an her zaman `false` döner, `backfillCustomVerdictOnPayload()` no-op ([`src/shared/heimdall/index.ts`](../src/shared/heimdall/index.ts)); motor henüz devreye alınmadı |

## Teknoloji yığını

| Katman | Teknoloji |
|--------|-----------|
| Dil | TypeScript 6.0 (strict, `noUncheckedIndexedAccess`) |
| Build | WXT 0.21 (Vite tabanlı extension bundler) |
| Runtime | Chrome MV3 (service worker, content scripts) |
| UI | Popup/sidepanel: vanilla TS; Options Dashboard: React island (ECharts/Tailwind v4) |
| Mesajlaşma | `@webext-core/messaging` + Zod |
| Depolama | `@webext-core/storage` → `chrome.storage.local` |
| HTTP | `ky` (özel retry mantığı) |
| Kuyruk | `p-queue` (scan ve rate limit) |
| Test | Vitest 4 (Node ortamı; DOM gereken testler `@vitest-environment happy-dom` ile override eder) |

Bağımlılıklar: [`package.json`](../package.json)

## Extension yüzeyleri

| Yüzey | Kaynak | Rol |
|-------|--------|-----|
| Background (service worker) | `src/entrypoints/background.ts` | Mesaj hub, tarama, feed, bildirim |
| Popup | `src/entrypoints/popup/` | Ana analist arayüzü |
| Side panel | `src/entrypoints/sidepanel.html` | Popup ile aynı UI (`popup/main.ts`) |
| Options | `src/entrypoints/options/` | Sekmeli ayarlar: Analytics, Integrations (VT/Abuse/URLScan/USOM/abuse.ch/OTX/anahtarsız), General, Copy summary, SIEM, On-page IOC, News sources, Notes, Data |
| Content script | `src/entrypoints/content.ts` | HTTPS sayfalarda IoC highlight + hover chip |

Minimum Chrome sürümü: **105** (`wxt.config.ts`).

## Dış bağımlılıklar (API)

| Servis | Kullanım |
|--------|----------|
| VirusTotal v3 | `https://www.virustotal.com` — peer IoC tarama (sync) |
| AbuseIPDB | `https://api.abuseipdb.com` — IP zenginleştirme |
| URLScan.io | `https://urlscan.io` — historical search (sync; ip/domain/url) + kullanıcı onaylı `unlisted` submit/poll |
| RSS feed'ler | Cyberscoop, BleepingComputer, FeedBurner, The Hacker News, SecurityWeek, KrebsOnSecurity |
| USOM | `https://siberguvenlik.gov.tr` — resmi uyarılar (News) + zararlı adres zenginleştirmesi |

Tüm uzak uç noktalar **HTTPS** olmalıdır; izin verilen host'lar `wxt.config.ts` içinde tanımlıdır.

## Yapılandırma modeli

- **`.env` dosyası yok** — build-time secret kullanılmaz.
- API key'ler kullanıcı tarafından Options sayfasından girilir ve `chrome.storage.local`'da saklanır (TTL: Options → General, varsayılan 14 gün; 7/14/30/60/90).
- Rate limit, UI tercihleri, geçmiş ve cache verileri aynı depolama katmanında tutulur.
- Manifest, CSP ve Chrome izinleri [`wxt.config.ts`](../wxt.config.ts) üzerinden üretilir.

## Proje dizin yapısı (özet)

```
.
├── src/              # Uygulama kaynak kodu
├── public/           # Statik asset'ler (ikon, CSS)
├── docs/             # Yazılım ekibi dokümantasyonu
├── wxt.config.ts     # WXT + manifest + CSP
├── package.json
└── .output/          # Build çıktısı (gitignore)
    ├── chrome-mv3/       # Production
    └── chrome-mv3-dev/   # Development (HMR)
```

### `src/` modül ağacı (kısa)

```
src/
├── entrypoints/          # WXT giriş noktaları (background, popup, options, content)
├── background/
│   ├── bootstrap.ts      # SW giriş — initBackground() çağrısı
│   ├── init.ts           # İnce wiring — handler'ları başlatır
│   ├── notifications.ts  # Kuyruk bildirimleri
│   └── handlers/         # messages, scan/feed/history handlers, ports, lifecycle, alarms, context-menu
├── core/
│   ├── ioc/              # IoC tespiti (Chrome-free, unit test)
│   ├── scoring/          # Heimdall motoru
│   └── schemas/          # Zod şemaları
├── services/
│   ├── scan/             # orchestrator, fan-out, compose, result, payload, reanalyze
│   ├── feeds/            # rss, news/, alarms, cache (USOM incident = news kaynağı)
│   ├── integrations/     # vt/, abuse/, urlscan/, usom/ (zararlı bağlantı), _template/
│   ├── rate-limiter/     # Throttle + scan kuyruğu
│   └── storage.ts        # Typed storage, API key TTL (services katmanı)
├── messaging/            # ProtocolMap, sender guards, broadcast
├── shared/
│   ├── storage-gateway.ts  # UI/messaging storage köprüsü
│   ├── ui-icons.ts         # SVG ikon fabrikası (popup + hover chip)
│   ├── ui-toast.ts         # Ortak toast API
│   └── summary/            # Copy summary (profil/contributor) + applyI18n()
├── i18n/
│   └── messages/         # en.ts, tr.ts
├── ui/
│   ├── popup/            # scan/, state/, feeds/, result/threat/, helpers/
│   └── options/          # tabs, settings/, dashboard/, integration-status, onboarding, form-dirty
└── content/
    ├── bootstrap.ts          # Dynamic import giriş noktası
    ├── index.ts              # Kurulum orchestrator
    ├── send-to-background.ts # Hafif BG proxy (Zod/protocol barrel yok)
    ├── page-ioc.ts           # Ayar + mark verdict
    ├── highlight/            # CSS Highlight registry, marks, hover chip
    ├── observe.ts            # DOM gözlem + mark kayıt
    ├── inline-scan.ts        # Chip → SCAN_SINGLE
    ├── content-scan.ts       # Skip kuralları + re-export
    ├── badge-visibility.ts   # Viewport / clip tarama kapısı
    ├── content-settings.ts   # Content ayar tipleri
    ├── content-utils.ts      # Metin/IoC yardımcıları
    ├── state.ts              # Content script durumu
    └── panel/                # Sayfa-içi panel (mount, render, events)
```

Kök dosyalar (`scan.ts`, `feeds.ts`, `state.ts` vb.) geriye dönük uyumluluk için ince barrel re-export sağlar; yeni kod alt klasörleri doğrudan import etmelidir.

Detaylı modül haritası, bootstrap akışı ve veri yolları için [MIMARI.md](./MIMARI.md) dosyasına bakın.

## İlgili dokümanlar

- Geliştirme ortamı: [GELISTIRME.md](./GELISTIRME.md)
