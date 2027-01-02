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
| `internetdb` | `integrations/keyless/` | sync (IPv4/IPv6) | enabled, 1s (keyless, **varsayılan kapalı**) |
| `hashlookup` | `integrations/keyless/` | sync (MD5/SHA1/SHA256) | enabled, 1s (keyless, **varsayılan kapalı**) |
| `dshield` | `integrations/keyless/` | sync (yalnız IPv4) | enabled, 1s (keyless, **varsayılan kapalı**) |
| `layer3intel` | `integrations/keyless/` | sync (yalnız genel IPv4) | enabled, 1s (keyless, **varsayılan kapalı**) |
| `spamhaus` | `integrations/keyless/` | sync (IPv4/IPv6, yerel eşleşme) | liste indirmeleri için 1s (keyless, varsayılan açık) |

Meta (origins, capabilities, defaults): [`src/shared/integrations/catalog.ts`](../src/shared/integrations/catalog.ts).

## Anahtarsız kaynaklar

Kod: `services/integrations/keyless/`, ortak sonuç metinleri `shared/integrations/keyless.ts`, Options'ta tek `keyless` sekmesi.

| ID | Uç nokta | Sinyal |
|----|----------|--------|
| `internetdb` | `GET https://internetdb.shodan.io/{ip}` | Her zaman `unknown` |
| `hashlookup` | `GET https://hashlookup.circl.lu/lookup/{md5,sha1,sha256}/{hash}` | `KnownMalicious` doluysa `suspicious`, yoksa `unknown` |
| `dshield` | `GET https://isc.sans.edu/api/ip/{ip}?json` | Her zaman `unknown` |
| `layer3intel` | [Open API](https://docs.layer3intel.com/docs/intel-api/open-api) `GET https://api.layer3intel.com/open/{ip}` | Her zaman `unknown`; risk puanı ve ağ bilgisi gösterilir |
| `spamhaus` | `https://www.spamhaus.org/drop/drop_v4.json`, `drop_v6.json` | Eşleşmede `suspicious`, yoksa `unknown` |

- **Varsayılan kapalı** olanlar göstergeyi üçüncü tarafa gönderir; güncelleme bunu kullanıcıya sormadan başlatmaz. Spamhaus'ta sorgulanan IP cihazdan çıkmaz.
- `KnownMalicious` kırmızı değildir: CIRCL zararsız EICAR dosyasını da böyle işaretler. `8.8.8.8` SANS listelerinde yer aldığı için SANS yalnızca bilgi verir.
- Yanıt, sorulan göstergeye ait değilse `errorKeylessMalformed` döner. SANS, tanımadığı yazımda (IPv6 dahil) hata yerine başka bir kaydın toplamlarını ve `number: false` verir; bu yüzden IPv6 hiç sorulmaz.
- Layer3 Intel yalnızca IPv4 destekler. Puan, zararlılığı değil trafiğin gizlenmiş veya otomatik olma olasılığını ölçer (`8.8.8.8` = 50/orta); bu yüzden hükme girmez. Ev bağlantısı proxy'leri ücretsiz API'de yer almaz; kartın bağlantısı olan `layer3intel.com/context/{ip}` sayfasında görünür. Sabit değerler gösterilirken çevrilir, kayıtta ham kalır; tanınmayan değer olduğu gibi yazılır. Bağlantı testi IP yerine bir ağ numarası (`AS13335`) sorar.
- 404 yalnızca JSON gövdeyle gelirse "veri yok" sayılır.
- **Listeler** (`services/reference-lists.ts`): Spamhaus DROP ve CISA KEV ilk ihtiyaçta indirilir, 24 saat geçerlidir. Yenileme başarısızsa 7 güne kadar eski kopya kullanılır ve kartta tarihi yazar. Kullanılabilir liste yoksa Spamhaus **hata** verir, "listede değil" demez; başarısız indirme 5 dakika sonra yeniden denenir. Spamhaus dosyasının son satırındaki kayıt sayısı tutmazsa dosya reddedilir.
- CISA KEV (`www.cisa.gov`) yalnızca InternetDB CVE döndürünce indirilir. Alınamazsa CVE'ler işaretsiz gösterilir ve bu belirtilir. CVE'ler Shodan'ın sürüm çıkarımıdır, doğrulanmış zafiyet değildir.
- Kullanım koşulları: InternetDB ticari olmayan kullanım için ücretsizdir. SANS verisi CC BY-NC-SA'dır, yeniden satılamaz, saniyede 1 istek beklenir. **Eklenti ücretli olursa bu iki kaynak yeniden değerlendirilmelidir.** Layer3 Intel [koşulları](https://layer3intel.com/terms-of-service) hizmetin izinsiz yeniden satılmasını ve dağıtılmasını yasaklar.

## AlienVault OTX

- Resmî API: `GET https://otx.alienvault.com/api/v1/indicators/{type}/{encodedIndicator}/general`.
  Path türleri `IPv4`, `IPv6`, `domain`, `hostname`, `url`, `file`; hash yanıtlarının `type` alanı `md5`, `sha1`, `sha256` olabilir.
  Kaynaklar: [DirectConnect API](https://otx.alienvault.com/api),
  [resmî SDK endpoint oluşturucusu](https://github.com/AlienVault-OTX/OTX-Python-SDK/blob/master/OTXv2.py),
  [desteklenen türler](https://github.com/AlienVault-OTX/OTX-Python-SDK/blob/master/IndicatorTypes.py).
- **`domain` / `hostname` ayrımı:** ICANN son ekinin hemen altındaki ad `domain` (`bbc.co.uk`, `github.io`), altındakiler
  `hostname` (`www.bbc.co.uk`, `x.duckdns.org`) ucundan sorulur. Yanlış uç hata vermez, HTTP 200 ile 0 pulse döner
  (2026-12-22'de canlı doğrulandı). Alt alan adı sorgusu kök alan adının pulse'larını içermez.
- OTX, IPv6'yı açık biçimde geri yazar; IOC eşleşmesi yazım farkını yok sayar. `/general` en çok 50 pulse döndürdüğü
  için 50 değeri `50+` gösterilir.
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
  Popup, side panel, sayfa içi kaynak özeti ve copy summary aynı canonical peer verisini kullanır. Özet metni
  `src/shared/summary/render.ts` içinde tek noktada son biçimini alır: her kayıt tek satıra indirilir (sayfa başlığı,
  pulse adı gibi üçüncü taraf metinler sahte satır ekleyemez) ve `defang` açıksa adresler tıklanamaz yazılır; kaynakların
  rapor bağlantıları (`summaryReportLink`) tıklanabilir kalır.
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

Reanalyze **async peer'ları atlar** (`skipAsyncPeers` → async plugin id'leri `skipIntegrationIds`'e genişletilir). Toplu tarama atlamaz; USOM dahil bütün açık kaynaklar sorulur. Non-streaming Phase B (`completeAsyncScanPeers`) 2026-12-20'de kaldırıldı — async tamamlama yalnız streaming core ile yapılır ([ADR-011](./adr/011-single-streaming-pipeline.md)).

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
| Tetikleyici | HTTP 429 hemen; 5xx, HTTP zaman aşımı ve bağlantı kopması **art arda 3 kez** olunca (yeniden denemeden sonra, `recordProviderFailure`) |
| Süre | 429: `Retry-After` veya 60 sn. Diğerleri: 30 sn; sonra ilk hata yeniden atlatır (60, ardından 120 sn) |
| Fan-out | Degrade süresince peer otomatik atlanır → `status: error`, `errorKey: errorProviderDegraded` |
| `ignoreProviderHealth` | Fan-out seçeneği; policy’de `bypassCache`’ten ayrı. PopupLive/ContextFull/reanalyze: true; BatchFast: false (IOC cache bypass, health korunur). Orchestrator: `opts.ignoreProviderHealth ?? !!opts.bypassCache` |
| Kullanıcı retry | `RUN_INTEGRATION_LOOKUP` handler başında `clearProviderDegraded(integrationId)` — tek peer yeniden deneme health kilidini kaldırır |
| Anahtar değişimi | `SAVE_API_KEY` / `CLEAR_API_KEY` işareti kaldırır; abuse.ch'de anahtar ortak olduğundan üç kaynak birden |
| Kaynaktan yanıt | 5xx dışındaki her yanıt hata sayacını sıfırlar. Başarılı yanıt kesinti işaretini kaldırır; 429 işareti süresi dolana kadar kalır |
| VT hesap uçları | `/users/me` ve `overall_quotas` rate limiter sırasına girmez ve health işaretini değiştirmez ([VT kota belgesi](https://docs.virustotal.com/docs/quota-consumption)) |
- Registry: [`src/services/integrations/registry.ts`](../src/services/integrations/registry.ts)
- One-off peer API: `RUN_INTEGRATION_LOOKUP` (kaynağı yeniden deneme; tarama Phase B değil. Geçmiş kaydı açmak sorgu göndermez)

### Kurumsal ağ

Vekil sunucu, TLS incelemesi veya kararsız bağlantı olan ağlar için [`http-client.ts`](../src/services/http-client.ts) davranışı:

- **Kopma:** Bağlantı koparsa istek 0,5–1 sn sonra bir kez yinelenir. Zaman aşımında yalnızca süresi 15 sn veya altındaki kaynaklarda yinelenir (VirusTotal hariç). VirusTotal'a URL gönderme ve URLScan gönderimi yinelenmez; ikinci bir gönderim oluşabilir.
- **Ağ geçidi hatası:** abuse.ch ve OTX'te 502/503/504 bir kez yinelenir (`retryOnStatus`).
- **Hata nedeni:** API yerine web sayfası gelirse `errorNetworkPage`, 407'de `errorNetworkProxyAuth`, bağlantı kurulamazsa `errorNetworkFailed` döner. Web sayfasıyla gelen 404 "kayıt yok" sayılmaz. Chrome, kopma ile engellenen yönlendirmeyi eklentiye ayrı bildirmez.
- **Bağlantı testi** (Options → Integrations, sayfanın altı): her açık kaynağa anahtarsız ve IOC'siz 3 istek gönderir ([`connection-check.ts`](../src/services/connection-check.ts), adresler katalogdaki `check`). Tarayıcı açıldığından beri biriken sonuç sayılarını da gösterir.

**BT ekibinden istenecekler** ("BT için alan adlarını kopyala" listesi için):

1. Alan adlarına izin ve vekil kimlik doğrulamasından muafiyet.
2. Sorun sürerse bu adresler için TLS incelemesinden muafiyet.
3. Chrome'un `runtime_blocked_hosts` ilkesinin bu adresleri kapsamadığının kontrolü.

`redirect: 'error'` ve `credentials: 'omit'` ağ sorununu gidermek için gevşetilmez; anahtarın başka bir adrese gitmesini önlerler.

### Kısmi yenileme (tek peer retry, VT yeniden analizi)

- **Aynı yol:** Tek peer sorgusu [`single-peer.ts`](../src/services/scan/single-peer.ts) üzerinden fan-out'un ayar, URL gizliliği (`scanFullUrls`) ve süre sınırı adımlarını kullanır.
- **VT yeniden analizi yalnız VT'yi sorgular;** diğer sağlayıcıların kotası harcanmaz, kartları korunur.
- **Karar kuralı tektir:** `aggregateThreatFromPeers`. Başarısız yenileme, sağlam bir kartın yerini almaz.
- **Kayıt:** Başarılı yenileme mevcut Son taramalar satırını ve "son sonuç" kaydını yerinde günceller (`persistRefreshedPeers`); `ts`, sıra, analytics ve event log değişmez. Silinmiş satır yeniden oluşturulmaz, kart verisi olmayan eski satırlara dokunulmaz.
- **Cache:** O IOC'nin SW cache girdileri düşürülür, content'e `SCAN_CACHE_CLEARED` yayınlanır.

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

1. `_template` iskelet + **abuse/usom** kalıbını kopyala → `integrations/<id>/` (`registerIntegrationKit`; meta = `getCatalogEntry(id)!`)
2. [`catalog.ts`](../src/shared/integrations/catalog.ts) satırı — `retry` ve `check` (Bağlantı testi: anahtarsız yanıt veren, IOC içermeyen adres) zorunlu; opsiyonel `httpTimeoutMs` (set ise client’ta `integrationRequest({ timeoutMs })`); `resultCardOrder` dahil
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
- Karar: ThreatFox eşleşmesi güven ≥ 50 ise `malicious`, altındaysa `suspicious`. URLhaus'ta birebir URL `malicious`;
  host eşleşmesi yayında URL varsa `suspicious`, yoksa `unknown`. MalwareBazaar eşleşmesi `malicious`. `no_result`/`no_results`/`hash_not_found` = `unknown` / No data.
  HTTP 404 veri yok sayılmaz; endpoint/servis hatası olarak gösterilir.
- URLhaus host sorgusu IPv6 desteklemez (atlanır). URL'ler fragment'siz ve küçük harfli host ile sorgulanır.
- ThreatFox SHA1 sorgulamaz; MD5/SHA256 destekler. API'de süresi dolmuş (6 aydan eski) IOC'ler görünmeyebilir.
- Rapor başına en fazla 10 kayıt gösterilir; kesmeden önce yayındaki URL'ler ve yüksek güvenli kayıtlar öne alınır.
  Okunamayan satır atlanır; hiç eşleşme yoksa ve okunamayan satır varsa "veri yok" değil hata döner. Gösterge, malware ailesi, tür, güven düzeyi,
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

## VirusTotal notu

- **Kota:** Ücretsiz plan dakikada 4, günde 500 istek verir ([VT belgesi](https://docs.virustotal.com/reference/public-vs-premium-api)). Varsayılan aralık bu yüzden 16 sn'dir ve her ek istek en az 16 sn ekler. Premium anahtarda aralık Options → VirusTotal → API hız sınırları bölümünden kotaya göre düşürülebilir.
- **Erken karar:** Ana rapor gelince `ctx.onPartial` ile hemen yayınlanır. İlişki ve MITRE istekleri sürerken `vt`, `pendingPeers` içinde kalır ama kartı `ok` olur. Bitmiş kart durumu `pendingPeers`'tan üstündür (`isTerminalPeerStatus`); tarama yarıda kesilirse karar korunur.
- **Ek isteklerin bütçesi:** İlişki ve MITRE istekleri peer süresinden (`ctx.deadlineAt`) 2 sn önce kesilir. Süre yetmezse yalnız bu ayrıntılar eksik kalır. Yeniden analiz taramasında süre 45 sn olduğundan, dosyalarda MITRE isteği varsayılan aralıkla sığmaz.
- **Ek istek hataları:** Bir kez denenir (`retry: false`). 5xx/timeout VT'yi `degraded` yapmaz; 429 yapar ve kalan ek istekleri durdurur, çünkü kota ortaktır.
- **Hesap adı ve kota:** `/users/me` yalnızca anahtarı sınar. VT'de `me` "ben" anlamına gelmez ([belge](https://docs.virustotal.com/reference/user): `{id}` kullanıcı kimliği veya API anahtarı); `id: "me"` dönen profil başkasınındır, adı ve kotası gösterilmez. Anahtar URL yoluna yazılmaz; ad ve kota, Options → VirusTotal ayarlarındaki isteğe bağlı kullanıcı adıyla (`vtUsername`) `/users/{ad}` ve `/users/{ad}/overall_quotas` üzerinden okunur. Ad yalnızca yanıt o hesabın anahtarını veya yalnız sahibine açık kotayı içeriyorsa gösterilir; değilse "eşleşmiyor" yazar. Ad girilmemişse ikisi de boş kalır.
- **Bilinmeyen URL:** Tek taramada URL VT'ye gönderilir ve analiz beklenir. Süre içinde bitmezse `errorVtAnalysisPending` döner. Toplu taramada (`skipPolling`) gönderilmez, sonuç "VT'de kayıt yok" olur.
- **`resolutions`:** Domain taramasında IP, IP taramasında hostname gösterilir. Sayaçlar `ip_address_last_analysis_stats` / `host_name_last_analysis_stats` alanlarından okunur.
- **`whois`:** VT düz metin döndürür; registrar ile oluşturma/güncelleme tarihleri bu metinden ayrıştırılır.

## AbuseIPDB notu

- **İki uç nokta, iki ayrı günlük kota:** Skor `/check`'ten (ücretsiz plan: 1.000/gün), kategori dökümü `/reports`'tan (100/gün) gelir. `/reports` yalnız `abuseReports` açık profillerde çağrılır. Kaynak: [AbuseIPDB API](https://docs.abuseipdb.com/).
- **Döküm isteğe bağlıdır:** `/reports` başarısız olursa lookup yine `ok` döner. Sonuçta `reportsUnavailable: true` olur, `windowReportTotal` ve `fetchedReports` boş kalır (0 yazılmaz).
- **Kota dolunca:** `/reports` 429 dönerse `Retry-After` süresince aynı anahtarla tekrar çağrılmaz. Bu kayıt bellektedir; service worker yeniden başlarsa bir kez daha denenir.
- **Sağlık takibi:** `/reports` çağrısı `trackHealth: false` ile yapılır, AbuseIPDB'yi `degraded` yapmaz. `/check` hataları yapar.
- **Ortak retry kuralı (tüm sağlayıcılar):** `Retry-After`, sağlayıcının `backoffMaxMs` değerini aşıyorsa yeniden denenmez.

## URLScan notu

URLScan önce historical search çalıştırır (`timing: sync`; IoC: ip/domain/url). Domain veya URL sonucu bulunamazsa popup, hedefi yalnız kullanıcı onayıyla `unlisted` tarama olarak `POST /api/v1/scan` endpoint'ine gönderebilir. IP/hash submit edilmez. Pending UUID, MV3 worker yeniden başlasa da duplicate submit'i engellemek için en fazla 10 dakika `chrome.storage.session` içinde tutulur. Sonuç ilk kez 30 saniye sonra UUID ile poll edilir; 404 “henüz hazır değil”, 410 “silinmiş/erişilemez” kabul edilir. Canonical-only (`PEER_TO_FLAT` boş). Popup detay paneli isteğe bağlı screenshot için `GET_URLSCAN_SCREENSHOT` kullanır.

**Verdict kuralları:**
- **Search API isabetinde karar zaten varsa** (`verdicts.urlscan.malicious` + `score`), Result API çağrılmaz.
- **Karar yoksa** Result API'den alınır. Bu istek başarısız olursa (429/5xx/ağ hatası) isabet yine gösterilir: sınıflandırma `unknown` olur ve `verdictUnavailable: true` ile not düşülür. Abort ise iletilir.
- **"Meşru" (`legitimate` → `clean`) kapsamı:** Yalnız taramanın son sayfası sorgulanan hedefle aynı site olduğunda geçerlidir. Site karşılaştırması tldts registrable domain'e göre yapılır; özel ekler (`blogspot.com` gibi) ayrı site sayılır, IP sorgusunda `page.ip` eşleşmelidir.
- **Başka siteye yönlenen taramalar:** Cloaking ile tanınmış bir markaya yönlenen tarama `unknown` olur; zararlı karar korunur. Kullanıcı onayıyla gönderilen taramanın sonucu da aynı kurala tabidir; hedef `task.url` alınır.
- **Popup birleştirmesi:** Tamamlanan gönderim sonucu popup'ta birleştirilirken toplam karar `aggregateThreatFromPeers` ile hesaplanır. Böylece bekleyen bir peer varken veya VT hata vermişken "temiz" denmez.
- **Bağlantı testi** yalnız Search API çağırır.

## USOM notu

USOM **address** lookup: `timing: async` — streaming yüzeylerde diğer peer'larla birlikte (`phase=all`). Toplu tarama da (`BatchFast`) USOM'u sorar; hız sınırı satırları yavaşlatabilir. USOM **incident** indeksi News kataloğudur. Options → USOM rate-limit kartı (`integrationRateLimits.usom`).

Resmî kritiklik ölçeğinde 1 en düşük, 10 en yüksek risktir ([SSS](https://siberguvenlik.gov.tr/sss)).

**Eşleştirme kuralları:**
- **Sorgu biçimi:** USOM `url` kayıtları şemasızdır (`host/path/?query`) ve `q` parametresi alt dize araması yapar. Bu yüzden URL sorgusu şemasız `host+path` (www'siz, query'siz), domain sorgusu da www'siz gönderilir.
- **URL karşılaştırması:**
  - Anahtar: küçük harf host (www'siz) + path + query; şema yok sayılır.
  - Eşleşen durumlar: birebir eşleşme, path-segment öneki, aynı path'in query'li ya da query'siz hali. Böylece redakte edilmiş URL, takip parametreli kayıtla eşleşir.
- **URL'nin host'u:** URL kaydı eşleşmezse host için ikinci bir `domain` (ya da `ip`/`ip6`) sorgusu yapılır. Host listedeyse kartta `Tip: domain` görünür.
- **Domain:**
  - Listedeki domain'in alt domainleri eşleşir.
  - Listedeki bir alt domainin üst domain'i yalnız o kaydın kendi registrable sitesi içindeyse eşleşir. Site tldts PSL ile belirlenir, özel ekler dahil: `login.evil-bank.com` → `evil-bank.com` eşleşir, `x.blogspot.com` → `blogspot.com` eşleşmez.
- **IPv6:** `ip6` tipiyle sorgulanır ve kanonik biçimde karşılaştırılır.
- **Sınır:** Sorgu başına ilk 50 sonuç incelenir. Çok yaygın alt dizelerde birebir kayıt 50'nin dışında kalabilir.
Uygulama politikası: listed → kritiklik seviyesinden bağımsız malicious/kırmızı;
not listed → unknown/nötr. Kritiklik yalnız ayrıntı olarak gösterilir, güvenli kararı üretmez.
Eski history kartlarındaki ters/clean eşleme, görüntüleme sırasında ortak politikayla düzeltilir;
kalıcı geçmiş kayıtları yeniden yazılmaz.

HTTP timeout: `httpTimeoutMs: 12_000` (catalog) — VT/Abuse'tan farklı olarak USOM için ayrıca tanımlıdır (resmi bir SLA olmadığından diğer peer'lardan bağımsız, daha kısa bir bulkhead).

## Heimdall

Gizli stub — Options/popup UI yok; `scoreIoc` bağlanmadı. Compose `customVerdict` yazmaz.
