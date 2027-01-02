# Depolama (Storage)

Tüm kalıcı veriler **`chrome.storage.local`** üzerinde tutulur. Typed erişim için `@webext-core/storage` wrapper'ı kullanılır.

Kaynak dosyalar:

- [`src/services/storage.ts`](../src/services/storage.ts) — Typed schema, API key okuma, `getContentSettings()`
- [`src/shared/storage-gateway.ts`](../src/shared/storage-gateway.ts) — UI/messaging için `storageGet` / `storageSet` / `storageRemove`
- [`src/shared/storage-keys.ts`](../src/shared/storage-keys.ts) — API key ve history anahtar sabitleri
- [`src/shared/core.ts`](../src/shared/core.ts) — `STORAGE_KEYS`, TTL sabitleri
- [`src/messaging/protocol.ts`](../src/messaging/protocol.ts) — `CONTENT_SETTINGS_KEYS`

**.env veya build-time secret yoktur.**

## Storage wrapper

```typescript
export const localStorage = defineExtensionStorage<StorageSchema>(chrome.storage.local);
```

Promise tabanlı gateway (`storageGet`, `storageSet`, `storageRemove`) tüm doğrudan `chrome.storage.local` erişimini tek noktada toplar:

- **Services / background** — `@/services/storage` (typed schema + API key mantığı)
- **UI / messaging** — `@/shared/storage-gateway` (ince köprü; API key sabitleri `@/shared/storage-keys`)

UI katmanı `@/services/storage` import etmemelidir ([MODUL_SINIRLARI.md](./MODUL_SINIRLARI.md)).

`StorageSchema` interface'i tüm bilinen anahtarları tip güvenli şekilde tanımlar.

## API key'ler

| Anahtar | Açıklama |
|---------|----------|
| `vtApiKey` | VirusTotal API key |
| `vtApiKeySavedAt` | VT key kayıt zamanı (Unix ms) |
| `abuseipdbApiKey` | AbuseIPDB API key |
| `abuseipdbApiKeySavedAt` | Abuse key kayıt zamanı |
| `urlscanApiKey` | URLScan.io API key |
| `urlscanApiKeySavedAt` | URLScan key kayıt zamanı |
| `otxApiKey` / `otxApiKeySavedAt` | AlienVault OTX key ve kayıt zamanı; mevcut SW-only vault ve TTL |
| `abusechApiKey` / `abusechApiKeySavedAt` | ThreatFox, URLhaus ve MalwareBazaar için ortak Auth-Key ve kayıt zamanı |

Önceki `threatfoxApiKey`, `urlhausApiKey`, `malwarebazaarApiKey` kayıtları yalnız migration için okunur.
En yeni kayıt ortak vault'a taşınır; eski `savedAt` korunur ve eski anahtar kopyaları kaldırılır.
Ortak kayıt mevcutsa (boş/silinmiş/süresi dolmuş olsa da) otorite odur. Mevcut `SAVE`/`CLEAR`/`HAS_API_KEY`
mesajlarında üç source id de aynı ortak kayda gider; UI yalnız temsilci `threatfox` id'siyle bir kez kaydeder.

### TTL (Time To Live)

- Kullanıcı tercihi: `vtApiKeyTtlDays` — Options → General (`7 | 14 | 30 | 60 | 90 | 180 | 360`); varsayılan **14** (`DEFAULT_API_KEY_TTL_DAYS` / `normalizeApiKeyTtlDays`)
- Varsayılan ms sabiti: `API_KEY_TTL_MS` = 14 gün (`src/shared/core.ts`); runtime `apiKeyTtlMs(normalizeApiKeyTtlDays(...))`
- **Tek secret wipe sahibi:** `src/services/storage.ts` — `getStoredApiKeyState()`
- **Tek kuyruk (`withVault`):** tüm kasa okuma/TTL wipe/kayıt/silme işlemleri SW içinde sıralı çalışır; TTL wipe eşzamanlı `SAVE_API_KEY`'i silemez
- `isApiKeyExpired(savedAt, ttlMs)` ile kontrol edilir
- **TTL:** key (+ VT handle) silinir; **`savedAt` korunur** → boş key + geçmiş `savedAt` = durable `expired` marker (`HAS_API_KEY.expired`)
- **`clearStoredKey`:** yalnızca `CLEAR_API_KEY` / boş `SAVE_API_KEY` (explicit clear → `savedAt = 0`)
- **Legacy:** key var, `savedAt` yok/≤0 → one-time `savedAt = Date.now()`
- UI (popup/options) süresi dolmuş anahtarı forma yazmaz; popup `errorVtKeyExpired`, Options `optStatusKeyExpired`
- VT/Abuse/URLScan, OTX ve abuse.ch istemcileri TTL wipe için `getStoredApiKeyState` çağırır (yerel wipe yok)

**Vault epoch (`vtVaultEpoch`):** SW, vault kayıtları değişince (save/clear/migration/TTL wipe) monoton bir Unix ms damgası yazar. Trusted UI `chrome.storage.onChanged` içinde raw `vtApiKey.newValue` okumadan enable/test banner'larını yeniler (`savedAt` + `vtVaultEpoch`; [ADR-012](./adr/012-sw-only-secrets.md)). Yazarlar: `bumpVaultEpoch()` (`src/services/settings/integration-settings.ts`) **ve** `storage.ts` TTL wipe yolları (inline `Date.now()` patch).

**Güvenlik:** API key'ler content script'e gönderilmez. Content yalnızca `getContentSettings()` ile UI tercihlerini alır. HTTP header'lara ekleme yalnızca service worker'da yapılır. **SW-only vault (ADR-012 Accepted):** trusted UI raw `storageGet(vtApiKey|…)` yapmaz; persist/presence `SAVE_API_KEY` / `CLEAR_API_KEY` / `HAS_API_KEY` mesajları ile SW üzerinden yapılır. Ayrıntı: [ADR-012](./adr/012-sw-only-secrets.md), [GUVENLIK.md](./GUVENLIK.md).

## STORAGE_KEYS (typed registry)

Kaynak gerçek: [`src/shared/storage-keys.ts`](../src/shared/storage-keys.ts) (+ `STORAGE_KEYS` re-export [`src/shared/core.ts`](../src/shared/core.ts)).

| Sabit | Storage anahtarı | Açıklama |
|-------|------------------|----------|
| `contextScanResult` | `vtContextScanResult` | Popup/content/context sticky scan row (partial→final; side panel onChanged) |
| `scanPreset` | `vtScanPreset` | Aktif scan preset |
| `scanPresets` | `vtScanPresets` | Özel preset tanımları. VT ve AbuseIPDB formları ortak kullanır; her form yalnız kendi alanlarını, yalnız değiştiyse yazar |
| `copySummaryConfig` | `vtCopySummaryConfig` | Özet kopyalama profili (triage/report + section flags, v2). `defang` bayrağı (varsayılan açık) adresleri `hxxps://evil[.]com` biçiminde yazdırır |
| `copySummaryFields` | `vtCopySummaryFields` | (legacy) v1 alan matrisi — yoksa config buradan migrate edilir; v2 kayıtta silinir |
| `newsReadMap` | `vtNewsReadMap` | Okunmuş haber işaretleri |
| `newsSeenKeys` | `vtNewsSeenKeys` | Önceki ziyaretlerde listelenen haberler (en çok 500); olmayanlar "Yeni" rozeti alır |
| `newsCache` | `vtNewsCache` | RSS cache |
| `newsFetchedAt` | `vtNewsFetchedAt` | RSS son fetch zamanı |
| `newsFailedSources` | `vtNewsFailedSources` | Son çekimde yanıt vermeyen kaynakların adları |
| `newsSourcePrefs` | `vtNewsSourcePrefs` | Aktif/sıralı haber kaynak tercihleri |
| `popupActiveTab` | `vtPopupActiveTab` | Popup aktif sekme: `scan`, `page` veya `news` |
| `analytics` | `vtAnalytics` | Kullanım istatistikleri (`byDay` günlük sayaç; **60 gün** prune — `DEFAULT_ANALYTICS_DAYS_KEEP`) |
| `scanEvents` | `vtScanEvents` (+ `vtScanEvents.<id>` parçaları) | Per-scan event log (Options dashboard) — anahtar dizini tutar, olaylar parçalarda |
| `uiMode` | `vtUiMode` | `popup` veya `sidepanel` |
| `apiKeyTtlDays` | `vtApiKeyTtlDays` | API key saklama süresi (gün: 7/14/30/60/90/180/360; varsayılan 14) |
| `integrationEnabled` | `integrationEnabled` | Peer enable haritası (`Record<integrationId, boolean>`); legacy `vtIntegrationEnabled` okunur, yazımda kaldırılır |
| `integrationRateLimits` | `integrationRateLimits` | Peer rate-limit yapılandırması (`INTEGRATION_RATE_LIMITS_KEY`) |
| `vaultEpoch` | `vtVaultEpoch` | Vault değişikliği sinyali (ms); UI yenileme, secret `newValue` okumadan |
| `newsLastNotifyAt` | `vtNewsLastNotifyAt` | Son haber chrome bildirimi zamanı (ms); saatlik bildirim throttle SoT |
| `scanFullUrls` | `vtScanFullUrls` | Tam URL tarama tercihi |
| `vtUsername` | `vtUsername` | İsteğe bağlı VirusTotal kullanıcı adı; gizli değildir, yalnızca VirusTotal'a gönderilir |
| `heimdallEnabled` | `vtHeimdallEnabled` | Heimdall scoring tercihi (stub; motor henüz bağlı değil) |
| `batchUseAbuse` | `vtBatchUseAbuse` | Batch’te AbuseIPDB kullanılsın mı |
| `optionsActiveTab` | `vtOptionsActiveTab` | Options ana sekme |
| `optionsIntegrationTab` | `vtOptionsIntegrationTab` | Integrations alt sekmesi |
| `optionsSetupDismissed` | `vtOptionsSetupDismissed` | Kurulum checklist kapatıldı mı |
| `optionsSetupPresetsVisited` | `vtOptionsSetupPresetsVisited` | Kurulum — preset adımı ziyaret |
| `contentPanelScale` | `vtContentPanelScale` | Sayfa içi skor kartı ölçeği (`0.75`–`2`; ayrıca `CONTENT_SETTINGS_KEYS`) |
| `annotations` | `vtAnnotations` | Analist notları ve etiketleri (`tür + değer` anahtarı). Yalnız SW yazar; en çok 2.000 kayıt, not 1.000 karakter, 10 etiket. URL notu taranan adrese bağlıdır: "tam URL gönder" kapalıyken sorgu parametreleri atılır, bu yüzden yalnızca parametresi farklı adresler aynı notu paylaşır. "Geçmişi temizle" dokunmaz; TTL yok |
| `siemTemplates` | `vtSiemTemplates` | Yalnızca değiştirilen SIEM şablonları; hazır olanlar koddadır |
| `siemPlatform` | `vtSiemPlatform` | Son seçilen SIEM platformu |
| `siemDays` | `vtSiemDays` | Hazır SIEM sorgularının geriye baktığı gün sayısı (1–365, varsayılan 7) |
| `referenceDropV4` / `referenceDropV6` | `vtReferenceDropV4` / `vtReferenceDropV6` | Spamhaus DROP listesi `{ fetchedAt, rows: [cidr, sbl][] }`; 24 saat geçerli, en çok 7 gün kullanılır |
| `referenceKev` | `vtReferenceKev` | CISA KEV listesindeki CVE numaraları `{ fetchedAt, rows }`; aynı süreler |

**Sync notları:** Tablo `src/shared/storage-keys.ts` → `STORAGE_KEYS` ile hizalı tutulmalı. Session-only `skuldsightScanIntent` bu registry’de değildir (aşağıda). Options UI tercihleri hem burada hem “Options UI tercihleri” bölümünde aynı anahtarlara işaret eder.

### Copy summary (v2)

- **Profiller:** `triage` (kısa not) ve `report` (daha dolu); `activeProfile` popup/content kopyasında kullanılır.
- **Bölümler:** core (`identity`, `verdict`, `timestamps`, `links`) + peer contributor section id'leri (`vt.detections`, `abuse.score`, `urlscan.status` / `urlscan.latest` / `urlscan.hosting` / `urlscan.link`, `usom.link`, …).
- **Link modeli:** VT/Abuse permalink'leri core `links` bölümünde; URLScan `urlscan.link`, USOM `usom.link` contributor bölümünde.
- **Legacy:** `vtCopySummaryFields` yalnızca okuma/migrate; Options kaydı yalnızca `vtCopySummaryConfig` yazar.
- **Pending:** Progressive kopyada bekleyen peer varsa ilk satır `summaryPeersPending`; contributor satırı yok.

## Ek storage anahtarları

`storage.ts` / session içinde tanımlı, `STORAGE_KEYS` dışında kalan anahtarlar:

| Anahtar | Açıklama |
|---------|----------|
| `vtRecentHistory` | Son tekil taramalar listesi |
| `vtBatchHistory` | Batch tarama özet geçmişi |
| `vtNotifyQueued` | Kuyruk bildirimi tercihi |
| `vtNotifyNews` | Haber bildirimi tercihi |
| `vtNotifyContext` | Context menu tarama bildirimi |
| `skuldsightScanDraft` | (session) Pop-up giriş alanındaki taslak; ilk sonuç gelince veya toplu tarama bitince silinir, diske yazılmaz |
| `skuldsightNewsVisit` | (session) Haber ziyaretinin başındaki bilinen haberler; ziyaret 30 dakikalık arada sürer |
| `skuldsightOpenVuln` | (session) Heimdal bildirimi veya sağ tıkla istenen CVE `{ cve, ts }`; boş CVE gelen kutusunu açar |
| `vtVulnPrefs` | (local) Heimdal açık mı, en düşük seviye, gündem. Content script yalnızca `enabled` alanını okur |
| `vtVulnPush` | (local) Push durumu ve abonelik adresi. Adres gizlidir; günlüğe ve arayüze yazılmaz |
| `vtVulnInbox` | (local) Heimdal gelen kutusu; en çok 100 kayıt, 30 gün |
| `vtVulnWatch` | (local) Takip edilen CVE'ler, en çok 50 |
| `skuldsightOpenNews` | (session) Haber bildirimine tıklanma anı; açık panel Haberler'e geçer |
| `skuldsightNoteDraft:<tür>:<IoC>` | (session) Pop-up'ta yazılıp kaydedilmemiş not; kaydedince veya vazgeçince silinir, diske yazılmaz |
| `skuldsightNetworkStats` | (session) Kaynak başına ağ sonucu sayıları; IOC, adres veya anahtar içermez |
| `skuldsightScanIntent` | (session) Scan session intent — BG yazar; popup/sidepanel Stop UI port disconnect ile iptal eder ([ADR-011](./adr/011-single-streaming-pipeline.md) B5) |

## Options UI tercihleri (yalnızca options sayfası)

API key içermez; content script'e gönderilmez.

| Anahtar | Açıklama |
|---------|----------|
| `vtOptionsActiveTab` | Son açık ana sekme (`analytics` / `integrations` / `general` / `copy-summary` / `page-badges` / `news-sources` / `data`) |
| `vtOptionsIntegrationTab` | Integrations alt sekmesi (`vt` / `abuse` / `urlscan` / `usom` / `abusech` / `otx` / `keyless`) |
| `vtOptionsSetupDismissed` | Kurulum checklist banner'ı kapatıldı mı |
| `vtOptionsSetupPresetsVisited` | Kurulum checklist — tarama şablonları adımı ziyaret edildi mi |

Sekme konumu ayrıca URL hash ile paylaşılabilir (`#integrations/vt`, `#copy-summary`, `#page-badges`, `#general`, `#news-sources`, …). Kaynak: `src/ui/options/tabs.ts`.

## Content settings

Content script ve popup tarafından paylaşılan UI ayarları. **API key içermez.**

| Anahtar | Tip | Açıklama |
|---------|-----|----------|
| `vtUiLang` | string | UI dili (`en` / `tr`); kayıt yoksa tarayıcı dili (`resolveUiLang`) |
| `vtDomainBadgeBlacklist` | string | Sayfa içi IoC blacklist kuralları (newline). `alan[:port][/yol]`, `*.alan`, tam URL öneki, `/yol` öneki, sonda `/*`; IDN desteklenir. Ortada `*` ve CIDR desteklenmez |
| `vtDomainBadgeWhitelist` | string | Sayfa içi IoC whitelist kuralları (newline) |
| `vtContentIocListMode` | string | `blacklist` veya `whitelist` (varsayılan: blacklist) |
| `vtContentIocKinds` | object | `{ ip, domain, url, file, cve }` — sayfa içi tür filtreleri; `cve` ayrıca Heimdal'ın açık olmasını ister |
| `vtContentIocDensity` | string | `subtle` / `normal` / `strong` highlight yoğunluğu |
| `vtContentIocChip` | string | `hover` veya `off` — hover tarama chip’i |
| `vtContentPanelScale` | number | İkonla açılan sayfa içi skor kartının kalıcı ölçeği (`0.75`–`2`) |
| `vtPopupTheme` | string | Popup tema |
| `vtContentIocBadges` | boolean | Sayfa içi IoC highlight etkin mi; kayıt yoksa kapalı |
| `vtCopySummaryConfig` | unknown | Özet panosu profil/section config (v2) |
| `vtCopySummaryFields` | unknown | (legacy) v1 alan matrisi |

Bu anahtarlar `CONTENT_SETTINGS_KEYS` ile protocol katmanında da tanımlıdır; değişiklikler broadcast ile content script'lere iletilir.

## Rate limit yapılandırması

Anahtar: `integrationRateLimits` (`INTEGRATION_RATE_LIMITS_KEY`)

Defaults: `defaultRateLimitsFromCatalog()` (`src/shared/integrations/catalog.ts` → `src/shared/rate-limits.ts`). Örnek (catalog değişebilir):

```typescript
{
  vt:            { enabled: true,  intervalMs: 16000, intervalCap: 1 },
  abuse:         { enabled: false, intervalMs: 5000,  intervalCap: 1 },
  urlscan:       { enabled: true,  intervalMs: 2000,  intervalCap: 1 },
  usom:          { enabled: true,  intervalMs: 3000,  intervalCap: 1 },
  threatfox:     { enabled: true,  intervalMs: 3000,  intervalCap: 1 },
  urlhaus:       { enabled: true,  intervalMs: 3000,  intervalCap: 1 },
  malwarebazaar: { enabled: true,  intervalMs: 3000,  intervalCap: 1 },
  otx:           { enabled: true,  intervalMs: 3000,  intervalCap: 1 },
  // internetdb, hashlookup, dshield, layer3intel, spamhaus
  // her biri:   { enabled: true,  intervalMs: 1000,  intervalCap: 1 },
}
```

Kullanıcı aralığı clamp: `clampIntervalMs()` → **1–60 saniye** (peer başına). Eski `clampRateSec()` 15–20 sn VT-legacy yolu kullanılmamalı.

## Geçmiş (history)

| Anahtar | İçerik | Prune limiti |
|---------|--------|--------------|
| `vtRecentHistory` | Tekil tarama kayıtları (IoC, timestamp, payload özeti) | **max 100** (`MAX_RECENT_ENTRIES`, `services/analytics.ts`) — insertion order, en yeni önce |
| `vtBatchHistory` | Batch özet kayıtları (`batchSummarySchema`) | **max 10** (`MAX_BATCH_HISTORY_ENTRIES`, `services/analytics.ts`); batch `csv` max **100_000** karakter, `csvFileName` max **240** (`MAX_BATCH_HISTORY_CSV_CHARS` / `normalizeBatchSummary`) |
| `vtScanEvents` + `vtScanEvents.<id>` | Per-scan event log (IoC, verdict, kaynak, süre, peer özeti; başarılı + hatalı). Dizin (`ScanEventLogMeta`) + 250'lik parçalar; bir tarama yalnız dizini ve en yeni parçayı yazar (~120 KB; eskiden tüm günlük ~2,3 MiB). Eski tek-dizi biçimi ilk yazımda taşınır | **max 5000** (`MAX_SCAN_EVENTS`) + **3 MiB** (`SCAN_EVENTS_BYTE_BUDGET`) + **180 gün** (`SCAN_EVENTS_DAYS_KEEP`) — en eski parça bütün olarak düşer, okuyucu kesin sınırı uygular. Kota hatasında en eski yarı silinip yazım bir kez yeniden denenir — chronolojik, IoC dedupe yok |

Her yazımda liste `slice(0, MAX_*)` ile kırpılır. Recent/batch: aynı `id`/`ioc` varsa önce dedupe edilir (bkz. `appendBatchHistoryAndRecent`, `persistSingleScanSuccess`). Scan events: aynı `id` overwrite (IoC dedupe yok); newest-first + age/cap.

**Kısmi yenileme:** Tek peer retry veya VT yeniden analizi başarılı olursa mevcut `vtRecentHistory` satırı ve `vtContextScanResult` yerinde güncellenir. `vtContextScanResult.refreshed: true` satırını açık popup/side panel yeniden yüklemez; yalnız sonraki açılışta kullanılır.

**Recent History v2 (ADR-010):** Kayıt hem flat liste alanlarını hem `presentation.cards` tutar. Zengin VT alanları (hero/details/engineBreakdown/ilişki vb.) **yalnız flat**'te saklanır; presentation VT `detail` hafif stub (stats / threatLevel / permalink) — `chrome.storage.local` kota için çift yazım yok. Wire sparse ise flat, **ham** VT presentation detail'den seed edilir (`seedPayloadFromVtPresentation`); saklanan presentation VT detail sonra stub'lanır. Abuse/URLScan/USOM detail özet + hata `errorKey`/`errorVars` (URLScan canonical-only; screenshot data URL history'ye yazılmaz). Eski stub kayıtlar Recent'ten açılınca eksik kalır — IoC'yi yeniden tara.

Temizleme: `CLEAR_HISTORY_SECTION` mesajı (`section: 'batch' | 'general'`). `general`, `vtAnalytics` sayaçlarını da siler.

## Feed cache

| Anahtar | TTL kaynağı |
|---------|-------------|
| `vtNewsCache` / `vtNewsFetchedAt` | `services/feeds/rss.ts` — TTL: `NEWS_CACHE_TTL_MS` (10 dk); USOM incident satırları da bu cache'te birleşir |
| `vtNewsReadMap` | Popup okundu/yeni rozet durumu; **max 500** giriş (`pruneNewsReadMap`) |
| `vtNewsSourcePrefs` | Aktif/devre dışı haber kaynak tercihleri |

Auto-refresh Chrome alarm'ları `services/feeds/alarms.ts` üzerinden saatte bir çalışacak şekilde
yönetilir (`NEWS_AUTO_REFRESH_ALARM`, `NEWS_AUTO_REFRESH_INTERVAL_MINUTES = 60`). Auto-refresh
freshness kontrolü `NEWS_NOTIFY_MIN_INTERVAL_MS` (**60 dk**) kullanır; manuel / popup
yenileme hâlâ `NEWS_CACHE_TTL_MS` (**10 dk**) ile cache'e bakar (`rss.ts` `getNewsPayload`).

**Haber bildirimi throttle:** `vtNotifyNews` açıkken yalnız `REFRESH_NEWS` + `{ autoRefresh: true }` (alarm yolu) yeni öğe sayımı yapar. `vtNewsLastNotifyAt` ile en fazla **saatte bir** chrome bildirimi (`NEWS_NOTIFY_MIN_INTERVAL_MS` = 60 dk); damga bildirimden hemen önce yazılır (paralel alarm tick spam önleme). Manuel `REFRESH_NEWS` / popup yenileme bildirim göstermez.

## TTL matrisi

| Veri | Anahtar / konum | TTL / limit | Temizleyen |
|------|-----------------|-------------|------------|
| VT / Abuse / URLScan / OTX / abuse.ch API key | vault anahtarları + `*SavedAt` | Kullanıcı `vtApiKeyTtlDays` (7/14/30/60/90/180/360; varsayılan **14**); TTL wipe secret’ı siler, `savedAt` marker bırakır | `getStoredApiKeyState` (TTL); `clearStoredKey` (explicit clear) — hepsi `withVault` kuyruğunda |
| News bildirim throttle | `vtNewsLastNotifyAt` | **60 dk** minimum aralık (alarm auto-refresh) | `services/feeds/alarms.ts` `notifyNewNewsItemsHourly` |
| News RSS+USOM cache (manuel/popup) | `vtNewsCache` / `vtNewsFetchedAt` | **10 dk** (`NEWS_CACHE_TTL_MS`) | `services/feeds/rss` (stale → refetch) |
| News auto-refresh freshness | aynı cache anahtarları | **60 dk** (`NEWS_NOTIFY_MIN_INTERVAL_MS`; alarm yolu) | `services/feeds/alarms.ts` `refreshNewsWithOptionalNotification` |
| News okundu map | `vtNewsReadMap` | TTL yok; **max 500** (insertion order) | Popup `pruneNewsReadMap` (load + save) |
| Scan sonucu cache | in-memory `scan-cache` | **5 dk** (`SCAN_CACHE_TTL_MS`) | `services/scan/scan-cache` |
| Popup VT status cache | in-memory `vt-status-cache` | **5 dk** (`VT_STATUS_CACHE_TTL_MS`) | Popup invalidate / TTL |
| Context scan sonucu | `vtContextScanResult` | Live overwrite; mount + onChanged consume; abort/`!ok` terminalize pending; `CLEAR_HISTORY_SECTION` `general` siler (IOC taşır) | Popup mount / side panel onChanged |
| History | `vtRecentHistory` / `vtBatchHistory` | max **100** / max **10**; batch CSV gzip+base64 `csvGz` olarak tam saklanır (≤ **100_000** karakter; 250 satır ≈ 18 KB). Sığmazsa düz `csv` satır sınırında kesilir + `csvTruncated` | analytics slice + `CLEAR_HISTORY_SECTION` |
| Scan events | `vtScanEvents` (+ parçalar) | max **5000** + **3 MiB** + **180 gün**; `CLEAR_HISTORY_SECTION` (`general` tümü; `batch` yalnız `source:'batch'`) | `services/scan-events` (`clearScanEventLogInChain`) + history clear |
| Analytics `byDay` | `vtAnalytics.byDay` | **60 gün** (`DEFAULT_ANALYTICS_DAYS_KEEP` / `ANALYTICS_DAYS_KEEP`) | `shared/analytics.pruneByDay` + `services/analytics` |

## Storage access level

Background startup'ta `TRUSTED_CONTEXTS` access level ayarlanır (`background/handlers/lifecycle.ts` → `ensureTrustedStorageAccessLevel()`; `init.ts` tarafından çağrılır). Bu, extension sayfalarının storage'a erişimini kısıtlar; content script doğrudan API key okuyamaz.

## Yeni storage anahtarı ekleme

1. Anahtar adını `STORAGE_KEYS` veya `storage.ts` sabitlerine ekle
2. `StorageSchema` interface'ini güncelle
3. Content script'e sızmaması gereken veriler için `getContentSettings()` dışında tut
4. Gerekirse startup hook ve unit test ekle
5. [KATKI.md](./KATKI.md) PR checklist'ini uygula

## İlgili dokümanlar

- Rate limit detayı: [ENTEGRASYONLAR.md](./ENTEGRASYONLAR.md)
- Mesaj protokolü: [MESAJLASMA.md](./MESAJLASMA.md)
- Güvenlik: [GUVENLIK.md](./GUVENLIK.md)
