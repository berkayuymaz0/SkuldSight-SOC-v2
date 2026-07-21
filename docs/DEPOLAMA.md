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

### TTL (Time To Live)

- Sabit: `API_KEY_TTL_MS` = **14 gün** (`src/shared/core.ts`)
- **Tek temizleme sahibi:** `src/services/storage.ts` — `getApiKeys()` / `clearStoredKey()`
- `isApiKeyExpired(savedAt)` ile kontrol edilir
- UI (popup/options) süresi dolmuş anahtarı forma yazmaz / missing gibi gösterir; storage wipe yapmaz
- VT/Abuse istemcileri TTL clear için `getApiKeys()` çağırır (yerel wipe yok)

**Güvenlik:** API key'ler content script'e gönderilmez. Content yalnızca `getContentSettings()` ile UI tercihlerini alır. HTTP header'lara ekleme yalnızca service worker'da yapılır. **SW-only vault (ADR-012 Accepted):** trusted UI raw `storageGet(vtApiKey|…)` yapmaz; persist/presence `SAVE_API_KEY` / `CLEAR_API_KEY` / `HAS_API_KEY` mesajları ile SW üzerinden yapılır. Ayrıntı: [ADR-012](./adr/012-sw-only-secrets.md), [GUVENLIK.md](./GUVENLIK.md).

## STORAGE_KEYS (typed registry)

Kaynak gerçek: [`src/shared/storage-keys.ts`](../src/shared/storage-keys.ts) (+ `STORAGE_KEYS` re-export [`src/shared/core.ts`](../src/shared/core.ts)).

| Sabit | Storage anahtarı | Açıklama |
|-------|------------------|----------|
| `contextScanResult` | `vtContextScanResult` | Context menu tarama sonucu |
| `scanPreset` | `vtScanPreset` | Aktif scan preset |
| `scanPresets` | `vtScanPresets` | Özel preset tanımları |
| `copySummaryConfig` | `vtCopySummaryConfig` | Özet kopyalama profili (triage/report + section flags, v2) |
| `copySummaryFields` | `vtCopySummaryFields` | (legacy) v1 alan matrisi — yoksa config buradan migrate edilir |
| `newsReadMap` | `vtNewsReadMap` | Okunmuş haber işaretleri |
| `skuldsightScanIntent` | (session) | Scan session intent — BG yazar; product cancel UI henüz gated ([ADR-011](./adr/011-single-streaming-pipeline.md) B5) |
| `newsCache` | `vtNewsCache` | RSS cache |
| `newsFetchedAt` | `vtNewsFetchedAt` | RSS son fetch zamanı |
| `newsSourcePrefs` | `vtNewsSourcePrefs` | Aktif/sıralı haber kaynak tercihleri |
| `popupActiveTab` | `vtPopupActiveTab` | Popup aktif sekme |
| `analytics` | `vtAnalytics` | Kullanım istatistikleri |
| `uiMode` | `vtUiMode` | `popup` veya `sidepanel` |
| `scanFullUrls` | `vtScanFullUrls` | Tam URL tarama tercihi |

## Ek storage anahtarları

`storage.ts` içinde tanımlı, `STORAGE_KEYS` dışında kalan anahtarlar:

| Anahtar | Açıklama |
|---------|----------|
| `vtRecentHistory` | Son tekil taramalar listesi |
| `vtBatchHistory` | Batch tarama özet geçmişi |
| `vtNotifyQueued` | Kuyruk bildirimi tercihi |
| `vtNotifyNews` | Haber bildirimi tercihi |
| `vtNotifyContext` | Context menu tarama bildirimi |

## Options UI tercihleri (yalnızca options sayfası)

API key içermez; content script'e gönderilmez.

| Anahtar | Açıklama |
|---------|----------|
| `vtOptionsActiveTab` | Son açık ana sekme (`analytics` / `integrations` / `general` / `copy-summary` / `page-badges` / `news-sources` / `data`) |
| `vtOptionsIntegrationTab` | Integrations alt sekmesi (`vt` / `abuse`) |
| `vtOptionsSetupDismissed` | Kurulum checklist banner'ı kapatıldı mı |

Sekme konumu ayrıca URL hash ile paylaşılabilir (`#integrations/vt`, `#copy-summary`, `#page-badges`, `#general`, `#news-sources`, …). Kaynak: `src/ui/options/tabs.ts`.

## Content settings

Content script ve popup tarafından paylaşılan UI ayarları. **API key içermez.**

| Anahtar | Tip | Açıklama |
|---------|-----|----------|
| `vtUiLang` | string | UI dili (`en` / `tr`) |
| `vtDomainBadgeBlacklist` | string | Sayfa içi IoC blacklist kuralları (newline) |
| `vtDomainBadgeWhitelist` | string | Sayfa içi IoC whitelist kuralları (newline) |
| `vtContentIocListMode` | string | `blacklist` veya `whitelist` (varsayılan: blacklist) |
| `vtContentIocKinds` | object | `{ ip, domain, url, file }` — sayfa içi tür filtreleri |
| `vtContentIocDensity` | string | `subtle` / `normal` / `strong` highlight yoğunluğu |
| `vtContentIocChip` | string | `hover` veya `off` — hover tarama chip’i |
| `vtPopupTheme` | string | Popup tema |
| `vtContentIocBadges` | boolean | Sayfa içi IoC highlight etkin mi |
| `vtCopySummaryConfig` | unknown | Özet panosu profil/section config (v2) |
| `vtCopySummaryFields` | unknown | (legacy) v1 alan matrisi |

Bu anahtarlar `CONTENT_SETTINGS_KEYS` ile protocol katmanında da tanımlıdır; değişiklikler broadcast ile content script'lere iletilir.

## Rate limit yapılandırması

Anahtar: `integrationRateLimits` (`INTEGRATION_RATE_LIMITS_KEY`)

Defaults: `defaultRateLimitsFromCatalog()` (`src/shared/integrations/catalog.ts` → `src/shared/rate-limits.ts`). Örnek (catalog değişebilir):

```typescript
{
  vt:   { enabled: true,  intervalMs: /* catalog */, intervalCap: 1 },
  abuse:{ enabled: true,  intervalMs: /* catalog */, intervalCap: 1 },
  usom: { enabled: true,  intervalMs: 3000,          intervalCap: 1 },
}
```

Kullanıcı aralığı clamp: `clampIntervalMs()` → **1–60 saniye** (peer başına). Eski `clampRateSec()` 15–20 sn VT-legacy yolu kullanılmamalı.

## Geçmiş (history)

| Anahtar | İçerik |
|---------|--------|
| `vtRecentHistory` | Tekil tarama kayıtları (IoC, timestamp, payload özeti) |
| `vtBatchHistory` | Batch özet kayıtları (`batchSummarySchema`) |

Temizleme: `CLEAR_HISTORY_SECTION` mesajı (`section: 'batch' | 'general'`).

## Feed cache

| Anahtar | TTL kaynağı |
|---------|-------------|
| `vtNewsCache` / `vtNewsFetchedAt` | `services/feeds/rss.ts` — TTL: `NEWS_CACHE_TTL_MS` (10 dk); USOM incident satırları da bu cache'te birleşir |
| `vtNewsReadMap` | Popup okundu/yeni rozet durumu; **max 500** giriş (`pruneNewsReadMap`) |
| `vtNewsSourcePrefs` | Aktif/devre dışı haber kaynak tercihleri |

Auto-refresh Chrome alarm'ları `services/feeds/alarms.ts` üzerinden yönetilir (`NEWS_AUTO_REFRESH_ALARM`).

## TTL matrisi

| Veri | Anahtar / konum | TTL / limit | Temizleyen |
|------|-----------------|-------------|------------|
| VT / Abuse API key | `vtApiKey` + `*SavedAt`, `abuseipdbApiKey` + `*SavedAt` | **14 gün** (`API_KEY_TTL_MS`) | `services/storage` → `getApiKeys` / `clearStoredKey` |
| News RSS+USOM cache | `vtNewsCache` / `vtNewsFetchedAt` | **10 dk** (`NEWS_CACHE_TTL_MS`) | `services/feeds/rss` (stale → refetch) |
| News okundu map | `vtNewsReadMap` | TTL yok; **max 500** (insertion order) | Popup `pruneNewsReadMap` (load + save) |
| Scan sonucu cache | in-memory `scan-cache` | **5 dk** (`SCAN_CACHE_TTL_MS`) | `services/scan/scan-cache` |
| Popup VT status cache | in-memory `vt-status-cache` | **5 dk** (`VT_STATUS_CACHE_TTL_MS`) | Popup invalidate / TTL |
| Context scan sonucu | `vtContextScanResult` | tek seferlik consume | Popup mount / clear |
| History | `vtRecentHistory` / `vtBatchHistory` | kullanıcı silene kadar | `CLEAR_HISTORY_SECTION` |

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
