# Entegrasyonlar (Threat Intel)

SkuldSight **peer entegrasyon** mimarisi kullanır: her sağlayıcı bağımsız `lookup` çalıştırır; orchestrator fan-out + merge yapar. VT zorunlu ana motor değildir — Abuse-only / URLScan-only / USOM-only / VT-only birinci sınıftır.

## Mevcut entegrasyonlar

| ID | Dizin | timing | Rate limit |
|----|-------|--------|------------|
| `vt` | `integrations/vt/` | sync | enabled, 16s |
| `abuse` | `integrations/abuse/` | sync (IP) | disabled, 5s |
| `urlscan` | `integrations/urlscan/` | sync (ip/domain/url) | enabled, 2s |
| `usom` | `integrations/usom/` | async | enabled, 3s (keyless) |
| `threatfox` | `integrations/abusech/` | sync (IP/domain/URL/MD5/SHA256) | enabled, 3s |
| `urlhaus` | `integrations/abusech/` | sync (IP/domain/URL) | enabled, 3s |
| `malwarebazaar` | `integrations/abusech/` | sync (MD5/SHA1/SHA256) | enabled, 3s |
| `otx` | `integrations/otx/` | sync (IPv4/IPv6/domain/URL/MD5/SHA1/SHA256) | enabled, 3s |

Meta (origins, capabilities, defaults): [`src/shared/integrations/catalog.ts`](../src/shared/integrations/catalog.ts).

## AlienVault OTX

- Resmî API: `GET https://otx.alienvault.com/api/v1/indicators/{type}/{encodedIndicator}/general`.
  Path türleri `IPv4`, `IPv6`, `domain`, `url`, `file`; hash yanıtlarının `type` alanı `md5`, `sha1`, `sha256` olabilir.
  Kaynaklar: [DirectConnect API](https://otx.alienvault.com/api),
  [resmî SDK endpoint oluşturucusu](https://github.com/AlienVault-OTX/OTX-Python-SDK/blob/master/OTXv2.py),
  [desteklenen türler](https://github.com/AlienVault-OTX/OTX-Python-SDK/blob/master/IndicatorTypes.py).
- Settings → Integrations → AlienVault OTX: ayrı key, Save/Test/Clear, enable ve istek aralığı.
  Header `X-OTX-API-KEY`; SW-only vault ve mevcut anahtar saklama süresi kullanılır.
  Bağlantı testi `GET /api/v1/pulses/subscribed?limit=1` ile kimlik doğrulamalı erişimi denetler;
  genel sorgular anahtarsız da sonuç döndürebildiğinden bunlar key testi olarak kullanılmaz.
- Tek IOC için yalnız genel bağlam alınır; URL/file submission, dosya indirme veya hedef siteye erişim yoktur.
  URL query/fragment gizliliği mevcut fan-out ayarına tabidir. Private/reserved IP kontrolü mevcut util ile yapılır.
- Zod doğrulaması, istek/yanıt IOC eşleşmesi, 12 sn timeout ve ortak HTTP origin/auth sınırları uygulanır.
  400 geçersiz istek; 401/403 auth/erişim; 404 nötr boş sonuç; 429 kota; 5xx/network geçici hata.
  Diğer provider sonuçları OTX hatasından etkilenmez. Varsayılan 3 sn yerel pacing, resmî kota iddiası değildir.
- Kartlar pulse sayısı, ilk 10 benzersiz pulse, açıklama/yazar/UTC tarihler/etiketler,
  aktif veya pasif IOC ilişkisi, validation notları ve varsa ülke/ASN gösterir.
  Pulse sayısı zararlılık skoru değildir; OTX sinyali `unknown` kalır. Eşleşme yokluğu temiz kararı üretmez.
  Pulse bulunan kart mavi bilgi rengiyle, veri olmayan kart nötr gösterilir; bu renk genel verdict'i değiştirmez.
  Zone içermeyen OTX tarihleri resmî SDK gibi UTC kabul edilir.
- Rapor linkleri yalnız HTTPS `otx.alienvault.com/indicator/...` ve `/pulse/{id}` için kabul edilir;
  harici içerik text node olarak çizilir. Geçmişte ilk 3 pulse ve sınırlı metinler korunur.
  Popup, side panel, sayfa içi kaynak özeti ve copy summary aynı canonical peer verisini kullanır.
- Mevcut scan cache (5 dk / en çok 200 kayıt, SW belleği) cache kullanan content akışında OTX'i de kapsar.
  Popup/batch/context-menu canlı taramaları mevcut politika gereği taze sorgu yapar; SW yeniden başlayınca cache kaybolur.
  API key kaydetme/silme ortak scan cache'i temizler. Ek dependency eklenmez.
- Genel domain/URL/boş dosya MD5 sorguları canlı HTTP 200 ile; subscribed endpoint'in anahtarsız
  HTTP 403 yanıtı doğrulandı. Kullanıcının gerçek anahtarıyla yetkili erişim ayrıca Settings'ten test edilmelidir.
- Geçici profilli Chrome 157'de mock HTTP/dummy key ile Options save/test/rate/clear,
  popup → SW → sonuç → side panel akışı, light/dark dar ekran taşması ve OTX 429 sırasında
  VT sonucunun korunması doğrulandı; page error oluşmadı. WXT dev modunda da aynı akış doğrulandı.
- Dev sırasında `No testConnection for otx` / `unknown_integration`, çalışan SW'nin yeni provider'ı
  tanımadığını gösterir. Dev işlemini yeniden başlatıp `chrome://extensions` üzerinden eklentiyi
  yenileyin ve eski Options sekmesini yeniden açın. UI bu durumu yeniden yükleme mesajıyla açıklar;
  başarısız presence cevabını "Not configured" saymaz. Save ack + presence doğrulanmadan draft silinmez;
  geciken presence cevabı kullanıcının yeni girdisini veya tamamlanan bağlantı testini ezmez.

## Mimari

```
detectIoc
  → birincil yüzeyler (vt-single / context-menu / batch): runPeerLookupsStreaming (phase=all)
    → her peer bitince SCAN_RESULT phase=partial + pendingPeers (batch: progress no-op)
    → son peer / cache: phase=final
  → reanalyze: Phase A sync-only (`scanIoc` + `skipAsyncPeers`; prod caller yok — ADR-011)
```

Canlı reanalyze ve batch hızlı satır yolu **async peer'ları atlar** (`skipAsyncPeers` → async plugin id'leri `skipIntegrationIds`'e genişletilir). `completeAsyncScanPeers` yalnız test / legacy export; **production yüzeyi yok** — async tamamlama streaming core ile yapılır ([ADR-011](./adr/011-single-streaming-pipeline.md)).

- Canonical sonuç: [`src/services/scan/result.ts`](../src/services/scan/result.ts)
- Envelope (kanonik): [`src/core/integrations/peer-data.ts`](../src/core/integrations/peer-data.ts) — `{ signals?, detail }`  
  UI re-export: [`src/shared/integrations/peer-data.ts`](../src/shared/integrations/peer-data.ts)
- Compose: [`src/services/scan/compose.ts`](../src/services/scan/compose.ts)
- Legacy düz payload (history/CSV): [`src/services/scan/payload.ts`](../src/services/scan/payload.ts)
- Fan-out: [`src/services/scan/fan-out.ts`](../src/services/scan/fan-out.ts) — streaming primary; sync Phase A yalnız reanalyze (`skipAsyncPeers`); peer hang = `AbortSignal` + **`Promise.race`** (`errorPeerTimeout`). Plugin `lookup` **must** honour `LookupContext.signal`.

### Provider health (in-memory degrade)

Kaynak: [`src/services/integrations/provider-health.ts`](../src/services/integrations/provider-health.ts) — SW process belleği; yeniden başlayınca sıfırlanır.

| Davranış | Açıklama |
|----------|----------|
| Tetikleyici | Peer timeout / HTTP 429 / 5xx (retry sonrası) → `markProviderDegraded` |
| Varsayılan TTL | **~2 dk** (`DEFAULT_TTL_MS`); 429/5xx için kısa özel TTL'ler |
| Fan-out | Degrade süresince peer otomatik atlanır → `status: error`, `errorKey: errorProviderDegraded` |
| `ignoreProviderHealth` | Fan-out seçeneği; policy’de `bypassCache`’ten ayrı. PopupLive/ContextFull/reanalyze: true; BatchFast: false (IOC cache bypass, health korunur). Orchestrator: `opts.ignoreProviderHealth ?? !!opts.bypassCache` |
| Kullanıcı retry | `RUN_INTEGRATION_LOOKUP` handler başında `clearProviderDegraded(integrationId)` — tek peer yeniden deneme health kilidini kaldırır |
- Registry: [`src/services/integrations/registry.ts`](../src/services/integrations/registry.ts)
- One-off peer API: `RUN_INTEGRATION_LOOKUP` (history enrich vb.; tarama Phase B değil)

### Status sözlüğü

| status | Anlam |
|--------|--------|
| `ok` | Kullanılabilir sonuç |
| `pending` | Peer henüz bitmedi (`pendingPeers` / compose `pendingPeerIds`) |
| `skipped` | Kind / applicable değil |
| `disabled` | Kullanıcı kapalı veya key yok |
| `error` | Çağrı/parse başarısız |

## Plugin dosya yapısı

```
src/services/integrations/<id>/
├── client.ts / vt.ts / …
├── parse…
├── lookup.ts    # IntegrationLookupResult + peerData(detail, signals)
├── plugin.ts
└── index.ts
```

Şablon: [`integrations/_template/`](../src/services/integrations/_template/).

## Messaging (generic)

| Mesaj | Amaç |
|-------|------|
| `TEST_INTEGRATION_CONNECTION` | `{ integrationId, apiKey? }` — key yoksa SW storage |
| `SAVE_API_KEY` / `CLEAR_API_KEY` | SW-only secret vault (**options only** — ADR-012 / MESAJLASMA) |
| `HAS_API_KEY` | Presence-only DTO (options + popup; raw key yok) |
| `RUN_INTEGRATION_LOOKUP` | Tek peer one-off; cevap `{ status, data: PeerLookupData }` — tarama Phase B değil; çağrı öncesi `clearProviderDegraded` |
| `GET_URLSCAN_SCREENSHOT` | Popup-only; `{ uuid }` → güvenli boyut/mime kontrolüyle data URL (URLScan result screenshot) |
| `SUBMIT_URLSCAN_SCAN` | Popup-only; `{ ioc, iocKind: domain\|url }` → kullanıcı onayıyla `unlisted` scan UUID'si |
| `GET_URLSCAN_SCAN_RESULT` | Popup-only; `{ uuid }` → `pending` veya normalize edilmiş URLScan sonucu |

## Yeni entegrasyon ekleme

Agent skill (kanonik checklist): [`.cursor/skills/skuldsight-add-integration/`](../.cursor/skills/skuldsight-add-integration/) (`SKILL.md` + `touch-list.md` + `patterns.md`).

1. `_template` iskelet + **patterns/abuse/usom** kopyala → `integrations/<id>/` (`registerIntegrationKit`; meta = `getCatalogEntry(id)!`)
2. [`catalog.ts`](../src/shared/integrations/catalog.ts) satırı — `retry` zorunlu; opsiyonel `httpTimeoutMs` (set ise client’ta `integrationRequest({ timeoutMs })`); `resultCardOrder` dahil
3. [`register-all.ts`](../src/services/integrations/register-all.ts) + [`peer-to-flat.ts`](../src/shared/scan/peer-to-flat.ts) (`PEER_TO_FLAT`)
4. Key’li ise: vault `VAULT_INTEGRATION_IDS` ← catalog `requiresApiKey` + `API_KEY_STORAGE` mapping + Options api-keys (ADR-012); Options HTML hâlâ elle
5. i18n EN/TR
6. **Options** (`optionsTabId`): HTML panel + [`mount-bindings.ts`](../src/ui/options/mount-bindings.ts) enable/rate-save (+ key form) — load otomatik ≠ save otomatik
7. **Popup result kartı:** `registerPeerUiKit` — [`threat/peer-ui-kit.ts`](../src/ui/popup/result/threat/peer-ui-kit.ts) (iç API: `registerPeerCardRenderer` / [`threat/peer-registry.ts`](../src/ui/popup/result/threat/peer-registry.ts) / [`threat/cards.ts`](../src/ui/popup/result/threat/cards.ts))  
   - `chipSummary` / `chipLevel` / `isHostile` (uyum satırı + ızgara hücresi; gruplama: [`threat/peer-grid-group.ts`](../src/ui/popup/result/threat/peer-grid-group.ts))
   - `render(payload)` / `buildBody` — shell ızgara + tek detay paneli kurar ([`threat/peer-shell.ts`](../src/ui/popup/result/threat/peer-shell.ts)); HTML’e sabit peer kartı eklenmez
8. **Copy summary contributor:** `registerSummaryContributor` — [`shared/summary/contributors/`](../src/shared/summary/contributors/) + [`register-all.ts`](../src/shared/summary/contributors/register-all.ts)  
   - `applies(kind)` + `sections[]` (`defaultOn` triage/report)  
   - `contribute(payload) → PeerFactSlice` (önemli sinyaller; `disabled`/`skipped` → satır yok; `error` → peer'in **açık ilk** section'ında tek `summaryPeerError` satırı; `pending` → contributor satırı yok; engine başa `summaryPeersPending` koyar)  
   - `renderSection(sectionId, slice, t)`  
   - i18n: `optCopySection…` + `summary…` satır anahtarları  
   - Birim test: contribute + renderSection (mock slice)

**Dokunulmaz (ideal):** fan-out / compose; `wxt.config.ts` + `configs.ts` catalog’dan türetilir (elle origin/retry ekleme); yeni mesaj **tipi** yok (`TEST_*` / `RUN_*` generic). Vault enum key’li peer’da istisna.

## Kullanıcı enable

Storage: `integrationEnabled` (`INTEGRATION_ENABLED_KEY`; legacy `vtIntegrationEnabled` okunur). Options → her sekmenin ayar formunda enable; Save ile kayıt.

## Rate limiter

Defaults catalog `rateLimit.default`. Storage: `integrationRateLimits`. Options → her entegrasyon sekmesinde rate-limit kartı (VT / Abuse / URLScan / USOM).

## abuse.ch Community API

Üç bağımsız peer aynı aileye ait `integrations/abusech/` client/parser/lookup kalıplarını paylaşır;
fan-out, messaging ve global state sistemi mevcut pipeline üzerinden çalışır.

| Kaynak | Resmi sorgu ucu | İstek |
|--------|----------------|-------|
| ThreatFox | `https://threatfox-api.abuse.ch/api/v1/` | JSON POST `search_ioc` + `exact_match: true`; dosyada `search_hash` |
| URLhaus | `https://urlhaus-api.abuse.ch/v1/host/`, `/v1/url/` | Form POST `host` veya `url` |
| MalwareBazaar | `https://mb-api.abuse.ch/api/v1/` | Form POST `query=get_info&hash=…` |

- Options → **abuse.ch**: tek Auth-Key alanı ve tek kaydet/test/sil kontrolü vardır.
  Üç API aynı `abusechApiKey` vault kaydını kullanır. Bağlantı testi her kaynağı ayrı kontrol eder;
  kaynakların enable/rate-limit ayarları ve popup sonuçları bağımsız kalır.
- Önceki kaynak bazlı anahtarlardan en son kaydedileni ilk erişimde ortak kayda taşınır.
  Kayıt zamanı ve TTL korunur; eski kopyalar kaldırılır. Ortak kayıtta açık silme/expiry marker'ı varsa
  eski anahtar geri getirilmez. Migration/save/clear aynı SW kuyruğunda sıralanır.
- İstekler yalnız SW üzerinden, `Auth-Key` header'ı ile yapılır. Yeni origin izinleri catalog'dan
  manifest host permissions ve CSP'ye türetilir. Timeout 12 saniye, retry yok; 429 ayrı hata döner.
- 3 saniye istek aralığı uygulamanın koruyucu varsayılanıdır; resmi günlük kota değildir.
- Başarılı eşleşme `malicious`; `no_result`/`no_results`/`hash_not_found` = `unknown` / No data.
  HTTP 404 veri yok sayılmaz; endpoint/servis hatası olarak gösterilir.
- ThreatFox SHA1 sorgulamaz; MD5/SHA256 destekler. API'de süresi dolmuş (6 aydan eski) IOC'ler görünmeyebilir.
- Rapor başına en fazla 10 kayıt normalize edilir. Gösterge, malware ailesi, tür, güven düzeyi,
  ilk/son görülme, etiketler ve varsa dosya bilgisi gösterilir. Zararlı URL'ler metindir; bağlantılar
  yalnız allowlist doğrulanmış provider raporlarına gider.
- Mevcut 5 dakikalık tarama cache'i kullanılır. Anahtar kaydet/sil işlemi SW ve inline cache'lerini temizler.
- Popup/sidepanel ayrı provider hücreleri, canonical `peerSlots`/`presentation.cards`, recent history ve
  copy summary contributor'ları kullanır. Yeni legacy flat veri alanı eklenmez.
- IP genel verdict'i ilk score+level çiftinden sonra diğer peer'ların sinyallerini de hesaba katar;
  ThreatFox/URLhaus zararlı eşleşmesi temiz VT+Abuse çifti tarafından maskelenmez.
- Sample indirme, IOC gönderimi, YARAify/SSLBL/Feodo/Sandnet bu entegrasyon kapsamında değildir.

Resmi dokümanlar: [ThreatFox](https://threatfox.abuse.ch/api/),
[URLhaus sorgu API](https://urlhaus-api.abuse.ch/), [MalwareBazaar](https://bazaar.abuse.ch/api/).
Community kullanımında [fair use / ticari erişim koşulları](https://abuse.ch/terms-of-use/) geçerlidir.

## URLScan notu

URLScan önce historical search çalıştırır (`timing: sync`; IoC: ip/domain/url). Domain veya URL sonucu bulunamazsa popup, hedefi yalnız kullanıcı onayıyla `unlisted` tarama olarak `POST /api/v1/scan` endpoint'ine gönderebilir. IP/hash submit edilmez. Pending UUID, MV3 worker yeniden başlasa da duplicate submit'i engellemek için en fazla 10 dakika `chrome.storage.session` içinde tutulur. Sonuç ilk kez 30 saniye sonra UUID ile poll edilir; 404 “henüz hazır değil”, 410 “silinmiş/erişilemez” kabul edilir. Canonical-only (`PEER_TO_FLAT` boş). Popup detay paneli isteğe bağlı screenshot için `GET_URLSCAN_SCREENSHOT` kullanır.

## USOM notu

USOM **address** lookup: `timing: async` — streaming yüzeylerde diğer peer'larla birlikte (`phase=all`). Batch `BatchFast` `skipAsyncPeers` ile USOM'u skip listesine alır. USOM **incident** indeksi News kataloğudur. Options → USOM rate-limit kartı (`integrationRateLimits.usom`).

Resmî kritiklik ölçeğinde 1 en düşük, 10 en yüksek risktir ([SSS](https://siberguvenlik.gov.tr/sss)).
Uygulama politikası: listed → kritiklik seviyesinden bağımsız malicious/kırmızı;
not listed → unknown/nötr. Kritiklik yalnız ayrıntı olarak gösterilir, güvenli kararı üretmez.
Eski history kartlarındaki ters/clean eşleme, görüntüleme sırasında ortak politikayla düzeltilir;
kalıcı geçmiş kayıtları yeniden yazılmaz.

HTTP timeout: `httpTimeoutMs: 12_000` (catalog) — VT/Abuse'tan farklı olarak USOM için ayrıca tanımlıdır (resmi bir SLA olmadığından diğer peer'lardan bağımsız, daha kısa bir bulkhead).

## Heimdall

Gizli stub — Options/popup UI yok; `scoreIoc` bağlanmadı. Compose `customVerdict` yazmaz.
