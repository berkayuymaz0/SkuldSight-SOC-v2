# Modül Sınırları ve Import Kuralları

Bu doküman katman sınırlarını, modül sahipliğini ve ekip paralel çalışma kurallarını tanımlar.

## Katman diyagramı

```mermaid
flowchart TD
  entrypoints --> ui
  entrypoints --> background
  entrypoints --> content
  ui --> messaging
  ui --> i18n
  ui --> shared
  content --> shared
  content -.->|IPC sendToBackground| background
  background --> services
  background --> messaging
  services --> core
  services --> messaging
  shared --> core
  ui -.->|yasak| services
  content -.->|yasak| services
  core -.->|yasak| ui
  core -.->|yasak| background
```

> `content` → background is **IPC** via `sendToBackground()` (`src/content/send-to-background.ts`), not a module import. Dashed edge = runtime message, not a layer import.

## Import kuralları

| Kaynak | İzinli import | Yasak |
|--------|---------------|-------|
| `entrypoints/` | `ui/`, `background/`, `content/` bootstrap | Doğrudan `services/` |
| `ui/` | `messaging/`, `i18n/`, `shared/` (`storage-gateway`, `storage-keys`), `core/schemas` (tip only) | `services/`, `background/` |
| `content/` | `content/send-to-background.ts`, `shared/` (runtime: `page-ioc`, content-settings guard), `core/ioc/` (tip only) | `@/messaging/*`, `services/`, API key modülleri; `core/ioc` / `core/schemas` value import |
| `background/` | `services/`, `messaging/`, `core/` | `ui/` |
| `services/` | `core/`, `messaging/`, `shared/` (utils) | `ui/`, `content/` |
| `core/` | Yalnızca npm / diğer `core/` | Chrome API, `ui/`, `services/` |
| `shared/` | `core/` | `services/`, `ui/`, `messaging/` |
| `messaging/` | `core/schemas`, `shared/storage-gateway` | `services/`, `ui/` |

### Fitness (CI)

Architectural fences run in CI via `npm run fitness`:

| Script | Kural |
|--------|--------|
| `fitness:chrome-core` | `src/core` içinde `chrome.` / `browser.` yok |
| `fitness:layer-imports` | Yasak katman import’ları ([yukarıdaki tablo](#import-kuralları) ile hizalı alt küme + eslint); `rg` + `spawnSync` (shell yok); geçici allowlist: `scripts/fitness-layer-imports.allowlist` |
| `fitness:ui-flat-peers` | UI flat peer alan kullanımı — baseline ratchet (`scripts/fitness-ui-flat-peers-baseline.json`) |
| `fitness:catalog-drift` | Catalog ↔ registry ↔ PEER_TO_FLAT drift testi |
| `fitness:shared-scan-barrel` | `src/shared/scan/index.ts` public barrel SoT (wire\|session export’ları) |

### Tercih edilen import stili

- `@/shared/index` barrel yerine **doğrudan modül** import edin: `@/shared/core`, `@/shared/presets`
- **İstisna — `shared/scan`:** UI/content `@/shared/scan` barrel’ını tercih etsin (`presentation` / `peer-slot-read` / `peer-status` / `timeouts` / port-session factories). eslint: UI/content `history-trim` deep import yasak.
- Public API değişikliği yalnızca modülün `index.ts` veya ana export dosyası üzerinden

### `shared/scan` sahipliği (wire \| session \| history)

| Slice | Modüller | UI/content |
|-------|----------|------------|
| **wire** | `presentation`, `peer-slot-read`, `peer-status`, `timeouts` | Public — `@/shared/scan` |
| **session** | `port-session`, `batch-port-session`, `port-session-cancel`, `port-terminal` | Public — `@/shared/scan` |
| **history** | `history-trim`, `finalize-pending-payload`, `peer-to-flat` | Internal — barrel compat re-export; yeni deep UI import önerme |

## Modül sahipliği

| Alan | Dizin | Sorumluluk |
|------|-------|------------|
| Core / IoC / scoring | `src/core/` | Chrome-free mantık, Zod şemalar, unit test |
| Messaging | `src/messaging/` | ProtocolMap, sender guards, broadcast |
| Services | `src/services/` | Scan, feeds, typed storage, analytics |
| Integrations | `src/services/integrations/` | VT, Abuse, USOM address, yeni provider |
| Rate limiter | `src/services/rate-limiter/` | Throttle, scan queue |
| Background | `src/background/` | SW wiring, handlers, notifications |
| Content script | `src/content/` | Highlight, hover chip, panel, sayfa IoC; BG iletişimi `send-to-background.ts` proxy üzerinden ([ADR-014](./adr/014-content-send-to-background-proxy.md); port tarama `shared/scan/port-session*`) |
| Popup / side panel | `src/ui/popup/` | Toolbar UI, scan, result (`scan/`, `state/`, `result/threat/`, …) |
| Options | `src/ui/options/` | Sekmeli ayarlar, entegrasyon durumu, dashboard React island (`settings/`, `dashboard/`, `tabs.ts`, …); `services/scan-events` chronolojik event log |
| i18n | `src/i18n/` | EN + TR string tabloları (`messages/en.ts`, `messages/tr.ts`) |
| Shared utils | `src/shared/` | Presets, `summary/`, `heimdall/`, `storage-gateway`, `ui-icons.ts`, `ui-toast.ts`, `rate-limits.ts`, core constants |
| Settings (SW) | `src/services/settings/` | UI mode, bildirim tercihler, Heimdall flag re-export |
| Rate limit config | `src/shared/rate-limits.ts` | Storage anahtarı, varsayılan aralıklar, `clampIntervalMs` (UI erişimi) |
| Rate limiter runtime | `src/services/rate-limiter/` | Throttle, scan queue (yalnızca background/services) |

## Ne nerede (kanonik konumlar)

| Endişe | Konum |
|--------|--------|
| IoC tespiti | `src/core/ioc/detect.ts` |
| IoC metin yardımcıları | `src/core/ioc/text/` (`findUrlsInText`, hash, ranges) |
| Entegrasyon sözleşmesi (Chrome-free) | `src/core/integrations/` — `LookupContext`, `PeerLookupData`, `IntegrationLookupResult` |
| Heimdall motor (stub) | `src/core/scoring/engine.ts` |
| Heimdall iskelet (types/weights/rules) | `src/core/scoring/` |
| Heimdall ayar + signals | `src/shared/heimdall/` |
| Heimdall settings re-export | `src/services/settings/heimdall.ts` |
| UI mode / bildirim ayarları | `src/services/settings/uimode.ts` |
| Scan result (peer) | `src/services/scan/result.ts` → `ScanResult` / `byIntegration` |
| Legacy flat payload (kanonik tip) | `src/shared/scan/legacy-payload.ts` → `LegacyScanPayload` / `ScanPayload` |
| Legacy adapters | `src/services/scan/payload.ts` → `to/fromLegacyScanPayload` |
| Peer → flat mapper | `src/shared/scan/peer-to-flat.ts` |
| Scan presentation wire | `src/shared/scan` barrel → `presentation` (`ScanPresentationView`, helpers) |
| Page IoC gate/prefs | `src/shared/page-ioc/` |
| Integration catalog | `src/shared/integrations/catalog.ts` |
| Integration registry | `src/services/integrations/registry.ts` |
| Fan-out orchestrator | `src/services/scan/fan-out.ts` + `orchestrator.ts` |
| Scan result tipi (UI) | `src/core/schemas/ui-scan-payload.ts` → `ScanResultPayload` |
| Scan result Zod şeması | `src/core/schemas/scan-result.ts` |
| Port wire Zod (SCAN_RESULT / BATCH_*) | `src/core/schemas/scan-port-wire.ts` → messaging re-export |
| Lookup / peer timeout hata tipi | `src/core/integrations/provider-error.ts` |
| Batch / single port oturumu | `src/shared/scan` barrel → `batch-port-session` / `port-session` |
| VT parse (VT-özel) | `src/services/integrations/vt/parse/` |
| VT threat level (provider) | `src/services/integrations/vt/parse/stats.ts` |
| Abuse threat level (provider) | `src/services/integrations/abuse/abuse-parse.ts` |
| VT stats → threat (paylaşılan) | `src/shared/threat-level.ts` |
| Rate limit config | `src/shared/rate-limits.ts` (defaults ← catalog) |
| Options integration enable | `src/ui/options/integrations/` |
| Popup peer threat cards | `src/ui/popup/result/threat/cards.ts` |
| Özet render | `src/shared/summary/render.ts` (`renderCopySummary`) |
| Summary contributors | `src/shared/summary/contributors/` |
| Copy-summary config/migrate | `src/shared/summary/config.ts` (+ legacy `src/shared/copy-summary.ts`) |
| News source katalog | `src/shared/news-sources.ts` |
| News fetch/parse/cache | `src/services/feeds/news/`, `src/services/feeds/rss.ts` |
| USOM incident (News) | `src/services/feeds/news/usom-fetch.ts`, `usom-adapter.ts` |
| USOM zararlı bağlantı (entegrasyon) | `src/services/integrations/usom/` |
| News popup UI | `src/ui/popup/feeds/news.ts`, `news-search-ui.ts` |
| Heimdal istemcisi, push, gelen kutusu, takip | `src/services/vulns/` |
| Heimdal tipleri, sabitleri, özet metinleri | `src/shared/vulns/` (UI buradan alır; ayrıştırma `src/core/schemas/vulns.ts`) |
| Heimdal'dan gelen bağlantıların denetimi | `src/shared/vulns/links.ts` (yeni kaynak eklenince alan adı buraya yazılır) |
| Heimdal olayları ve mesajları | `src/background/handlers/vulns.ts` |
| Heimdal sekmesi, haberlerdeki seviye rozetleri | `src/ui/popup/vulns/` (`news-badges.ts`) |
| Sayfada işaretlenecek aralıklar (IoC + CVE) | `src/content/mark-ranges.ts` |
| Sayfadaki CVE kartı | `src/content/cve-card.ts`, çizimi `panel/render-cve.ts` |
| News options UI | `src/ui/options/news-sources.ts` |
| Storage (UI) | `src/shared/storage-gateway.ts` |
| Storage (services) | `src/services/storage.ts` |
| BG mesaj handler kaydı | `src/background/handlers/messages.ts` |
| Feed handler'ları | `src/background/handlers/feed-message-handlers.ts` |
| Scan handler'ları | `src/background/handlers/scan-message-handlers.ts` |
| History handler'ları | `src/background/handlers/history-message-handlers.ts` |
| Handler registry | `src/background/handlers/message-handler-registry.ts` |
| Content → BG proxy | `src/content/send-to-background.ts` → `sendToBackground()` — ESLint `content → @/messaging` yasağı; onaylı port istisnası: `shared/scan` ([ADR-014](./adr/014-content-send-to-background-proxy.md)) |
| Popup sonuç render | `src/ui/popup/result/` (`threat/render-context.ts`, …) |
| Options mount | `src/ui/options/mount.ts` + `mount-bindings.ts` |
| Options sekmeler / hash | `src/ui/options/tabs.ts` — `#integrations/vt`, `#copy-summary`, `#general`, `#news-sources`, … |
| Entegrasyon durum şeridi | `src/ui/options/integration-status.ts` |
| Popup → options açma | `src/ui/popup/helpers/theme-lang.ts` → `openOptions(hash?)` |
| Popup/sidepanel HTML | `src/entrypoints/popup/index.html` (sidepanel: `npm run sync:html`) |
| UI ikonları (SVG) | `src/shared/ui-icons.ts` — popup `data-ui-icon`, content hover chip |
| Toast geri bildirimi | `src/shared/ui-toast.ts` — popup `showCopyToast`, options `showToast` |
| i18n DOM uygulama | `src/shared/summary/dom-i18n.ts` → `applyI18n()` |

## Paralel çalışma (conflict riski)

| Geliştirici A | Geliştirici B | Risk |
|---------------|---------------|------|
| `ui/popup/result/` | `ui/options/settings/` | Düşük |
| `services/integrations/vt/` | `content/` | Düşük |
| `core/ioc/` | `services/scan/` | Orta — core önce merge |
| `i18n/messages/` (`en.ts`, `tr.ts`) | Herhangi UI PR | Yüksek — i18n PR izole |
| `background/handlers/` | `messaging/protocol.ts` | Orta — protocol önce |

## PR boyutu

- **Tek PR = tek modül veya tek alt klasör**
- **400+ satır diff** → bölün
- **ProtocolMap değişikliği** → background + UI reviewer
- Refactor PR'ları: davranış değişikliği yok; `npm test && npm run typecheck && npm run build`

## İlgili dokümanlar

- Katkı checklist: [KATKI.md](./KATKI.md)
- Mimari: [MIMARI.md](./MIMARI.md)
