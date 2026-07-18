# Entegrasyonlar (Threat Intel)

SkuldSight, threat intel sağlayıcılarını **plugin deseni** ile entegre eder. Her sağlayıcı `src/services/integrations/<id>/` altında izole modüllerden oluşur.

## Mevcut entegrasyonlar

| ID | Dizin | API | Varsayılan rate limit |
|----|-------|-----|----------------------|
| `vt` | `integrations/vt/` | VirusTotal v3 (`https://www.virustotal.com`) | enabled, 16s |
| `abuse` | `integrations/abuse/` | AbuseIPDB (`https://api.abuseipdb.com`) | disabled, 5s |

## Plugin dosya yapısı

**Şablon (yeni plugin):** [`integrations/_template/`](../src/services/integrations/_template/)

```
src/services/integrations/<id>/
├── client.ts    # HTTP, API key, throttle, connection test
├── parse.ts     # API yanıtı → scan result
└── index.ts     # Public export barrel
```

**Mevcut VT / Abuse (şablondan sapma — bilinçli):**

```
integrations/vt/
├── vt.ts          # HTTP, API key, throttle, poll, connection test
├── parse/         # stats, relationships, threat, …
└── index.ts

integrations/abuse/
├── abuse.ts       # HTTP, API key, enrichAbuseForIp
├── abuse-parse.ts
└── index.ts
```

### HTTP istemci sorumlulukları (`vt.ts` / `abuse.ts` veya şablonda `client.ts`)

- `INTEGRATION_ID` — rate limiter registry'deki kimlik
- `API_BASE` — provider base URL
- `getApiKey()` / `hasApiKey()` — `chrome.storage.local` okuma
- `integrationFetch()` — `throttle()` + `integrationFetchWithRetry()` ile HTTP (`AbortSignal` destekli)
- `testApiConnection()` — Options sayfası bağlantı testi

### parse sorumlulukları

VT için ayrıştırma modülleri `integrations/vt/parse/` altında parçalanmıştır (`stats.ts`, `relationships.ts`, `threat.ts`, …). Abuse tarafında `abuse-parse.ts` kullanılır.

- `extractStats()`, `extractIocDetails()` — VT/Abuse yanıt ayrıştırma
- `threatLevel()` — tehdit seviyesi (`malicious`, `suspicious`, `clean`, …)
- `buildRecentHistoryItem()`, `trimPayloadForHistory()` — geçmiş kayıt formatı

## Scan orchestrator

Tüm entegrasyon çağrıları [`src/services/scan/orchestrator.ts`](../src/services/scan/orchestrator.ts) üzerinden koordine edilir (`services/scan.ts` barrel re-export):

1. `detectIoc()` — IoC türü belirleme
2. `assertPublicRoutableIp()` — IP için private range guard
3. `enqueueScan()` — global scan kuyruğu (`p-queue`)
4. VT fetch + parse
5. İsteğe bağlı Abuse enrichment (`includeAbuse`, preset flags)
6. İsteğe bağlı USOM zararlı bağlantı enrichment — **tek taramada UI tarafında asenkron** (`ENRICH_USOM_FOR_IOC`); batch/skipExtras'ta atlanır
7. `scoreIoc()` — Heimdall `customVerdict`
8. Sonuç → port/UI

Preset sistemi (`quick`, `detailed`, `analyst`) hangi VT relationship preview ve Abuse flag'lerinin aktif olacağını belirler (`src/shared/presets.ts`).

## HTTP katmanı

Paylaşılan HTTP yardımcıları:

- [`src/services/http-client.ts`](../src/services/http-client.ts) — `integrationFetchWithRetry`, ky tabanlı
- [`src/services/rate-limiter/`](../src/services/rate-limiter/) — `throttle(integrationId, fn)`

AbuseIPDB auth: `Key` header (VT: `x-apikey` header).

## Rate limiter

Entegrasyon bazlı throttle yapılandırması:

```typescript
// defaults.ts
{
  vt:    { enabled: true,  intervalMs: 16000, intervalCap: 1 },
  abuse: { enabled: false, intervalMs: 5000,  intervalCap: 1 },
}
```

Kullanıcı yapılandırması Options → General → Behavior → Rate limits. Storage: `integrationRateLimits`.

Global scan kuyruğu: `services/rate-limiter/scan-queue.ts` — eşzamanlı tarama sayısını sınırlar.

## Yeni entegrasyon ekleme adımları

### 1. Plugin klasörü oluştur

```bash
cp -r src/services/integrations/_template src/services/integrations/<yeni-id>
```

- `INTEGRATION_ID` ve `API_BASE` güncelle
- Auth header desenini provider dokümantasyonuna göre ayarla
- `parse.ts` içinde response mapping implement et

### 2. Rate limiter registry

[`src/services/rate-limiter/types.ts`](../src/services/rate-limiter/types.ts) — `IntegrationId` union'a yeni ID ekle.

[`src/services/rate-limiter/defaults.ts`](../src/services/rate-limiter/defaults.ts) — varsayılan limit tanımla.

### 3. Scan orchestrator'a bağla

[`src/services/scan/orchestrator.ts`](../src/services/scan/orchestrator.ts) ve gerekirse [`presets-runtime.ts`](../src/services/scan/presets-runtime.ts) — yeni provider'ı tarama pipeline'ına entegre et (hangi IoC türlerinde çağrılacağını belirle).

### 4. Manifest ve CSP

[`wxt.config.ts`](../wxt.config.ts):

- `host_permissions` — yeni API host'u
- CSP `connect-src` — aynı host

### 5. Options UI

Kaynak: `src/ui/options/` — sekme tabanlı arayüz (Analytics, Integrations, General, Data).

- **Integrations** sekmesi: VT ve Abuse alt sekmeleri; API key, bağlantı testi, provider'a özel preset formları
- **General** sekmesi: UI modu, dil, davranış (rate limit, bildirimler)
- Entegrasyon durum şeridi ve kota: `integration-status.ts` (`GET_VT_QUOTAS`, `TEST_*_CONNECTION`)
- Gerekirse yeni `TEST_*` mesaj tipi ([MESAJLASMA.md](./MESAJLASMA.md) checklist)
- Popup'tan derin bağlantı: `openOptions('integrations/vt')` vb.

### 6. Storage

- Yeni API key anahtarları (`<provider>ApiKey`, `<provider>ApiKeySavedAt`)
- `StorageSchema` güncelle
- 14 gün TTL desenini koru ([DEPOLAMA.md](./DEPOLAMA.md))

### 7. Test ve doğrulama

- Parse fonksiyonları için unit test (mock JSON yanıt)
- `npm test && npm run typecheck && npm run build`
- [GUVENLIK.md](./GUVENLIK.md) smoke test

## VirusTotal özel notlar

- Analysis polling: `pollVtAnalysis()` — async analiz tamamlanana kadar bekler
- Reanalyze: `VT_REANALYZE` mesajı → [`services/scan/reanalyze.ts`](../src/services/scan/reanalyze.ts)
- Quota: `GET_VT_QUOTAS` → `fetchVtQuotas()`
- Relationship preview: IoC türüne göre farklı VT relationship endpoint'leri (`presets-runtime.ts` içinde `VT_REL_PREVIEW_BY_KIND`)

## AbuseIPDB özel notlar

- Yalnızca **IP** IoC türünde zenginleştirme
- `ENRICH_ABUSE_FOR_IP` mesajı veya scan pipeline `includeAbuse` flag'i
- `assertPublicRoutableIp()` — private IP'lere istek gönderilmez
- Varsayılan olarak rate limit **kapalı**; kullanıcı etkinleştirmeli

## USOM zararlı bağlantılar

- Keyless API: `https://siberguvenlik.gov.tr/api/address/index` — sabitler `src/shared/feeds/usom-address.ts`
- Entegrasyon katmanı: `src/services/integrations/usom/` (`lookupUsomForIoc`, `searchUsomAddresses`) — VT/Abuse ile aynı seviye
- **ip**, **domain**, **url** IoC türlerinde tek tarama sonrası UI `ENRICH_USOM_FOR_IOC` ile asenkron zenginleştirme yapılır (VT sonucu hemen gösterilir)
- Batch tarama (`skipExtras: true`) sırasında USOM sorgusu **atlanır** (250 satıra kadar ek API yükünü önler)
- Listelenmiş IOC için üst düzey `threatLevel` yükseltilir (asla düşürülmez); Heimdall sinyali enrich yanıtında güncellenir
- Tarama sonrası zenginleştirme: `ENRICH_USOM_FOR_IOC` mesajı ([MESAJLASMA.md](./MESAJLASMA.md))
- USOM resmi uyarıları (`/api/incident/index`) News kataloğunda `kind: usom` kaynağı olarak birleşik timeline'da gösterilir (`src/services/feeds/news/usom-fetch.ts` + `usom-adapter.ts`)

## IoC normalizasyonu

Kullanıcı girdisi taramadan önce normalize edilir (`normalizeIocInput` in `src/shared/core.ts`):

- Defang: `hxxp` → `http`, `[.]` → `.`
- Python bytes repr: `b'host.example.com'` → `host.example.com`
- VT glue hatası: `.comvt` → `.com`

## İlgili dokümanlar

- Depolama ve API key TTL: [DEPOLAMA.md](./DEPOLAMA.md)
- Mesaj protokolü: [MESAJLASMA.md](./MESAJLASMA.md)
- Güvenlik: [GUVENLIK.md](./GUVENLIK.md)
