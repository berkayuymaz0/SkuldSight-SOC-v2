# Güvenlik

Son inceleme ve doğrulama sonuçları: [13 Kasım 2026 güvenlik incelemesi](./SECURITY_REVIEW.md).

## abuse.ch entegrasyonu

ThreatFox, URLhaus ve MalwareBazaar sorguları service worker'da çalışır; Auth-Key yalnız header'a
eklenir ve mevcut vault/TTL kurallarıyla tek `abusechApiKey` kaydında saklanır. Üç provider bu kaydı
paylaşır; Options'ta tek anahtar alanı bulunur. Migration eski kayıt zamanını korur, eski kopyaları
kaldırır ve açık silme sonrası anahtarı geri getirmez. Her kaynak için yalnız resmi API host'u izni vardır.
Redirect reddedilir; custom auth header farklı bir host'a taşınamaz. Yanıt hataları key/request objesi
içermeyen sabit hata kodlarına çevrilir. Zod envelope kontrolü ve bounded normalization uygulanır.
Özel/rezerve IP'ler mevcut validator ile engellenir; credential içeren URL'ler mevcut IOC normalizer'dan geçer.
UI'da malware URL'si ve provider metinleri `textContent` ile gösterilir. Tıklanabilir linkler yalnız
doğrulanmış HTTPS rapor sayfalarıdır; malware indirme veya submission endpoint'i kullanılmaz.

SkuldSight SOC güvenlik invariant'larını ve release öncesi kontrol listesini tanımlar.

## Güvenlik mimarisi (özet)

```mermaid
flowchart LR
  Content[content_script] -->|settings_only| BG[background]
  Popup[popup_options] -->|sendMessage_port| BG
  BG -->|API_key_in_SW| VT[VirusTotal]
  BG -->|API_key_in_SW| Abuse[AbuseIPDB]
  BG -->|API_key_in_SW| URLScan[URLScan_io]
  Content -.->|NO_api_key| X[blocked]
```

- **HTTP auth header'larına API key ekleme yalnızca background service worker'da** yapılır
- **API key persist ve okuma yalnızca service worker'dadır** (`SAVE_API_KEY` / `CLEAR_API_KEY` = **options only**; `HAS_API_KEY` / `TEST_INTEGRATION_CONNECTION` / `GET_VT_QUOTAS` = trusted UI). Trusted UI (options/popup) raw key material'i `chrome.storage.get` ile okumaz — yalnızca presence / quota DTO ([ADR-012](./adr/012-sw-only-secrets.md); matris: [MESAJLASMA.md](./MESAJLASMA.md)). Residual: aynı extension context'te `chrome.storage.onChanged` callback'i `changes[vtApiKey].newValue` alabilir — asla log/forward edilmez; UI yenileme `savedAt` / presence üzerinden yapılır.
- Content script `getContentSettings()` ile yalnızca UI tercihlerini alır
- Tüm uzak istekler background üzerinden gider
- Ortak HTTP katmanı anahtarlı hedefi provider kataloğundaki HTTPS origin'ine bağlar;
  userinfo ve başka origin reddedilir. Anahtarlı çağrılarda ve URLScan screenshot'ta
  redirect kapalıdır. HTTP hatalarının ham Request/options nesneleri dışarı taşınmaz.
- Background logger yalnız çağrı bağlamı ve sabit hata kategorisi yazar; message,
  stack, cause ve Request nesnelerini loglamaz.
- Vault işlemleri ortak `ensureTrustedStorageAccess` Promise'ını bekler. Erişim
  kısıtı uygulanamazsa anahtar okunmaz/yazılmaz; mesaj dinleyicileri yine senkron
  kaydedilir. Host sayfasından gönderilen sentetik tıklamalar scan, UI açma veya
  panoya sonuç yazma işlemini tetikleyemez (`Event.isTrusted`).
- Ortak provider HTTP gövdesi 8 MiB ve 15 saniye okuma sınırına tabidir; URLScan
  submit yanıtı da bu kontrolden geçer. Retry-After beklemesi provider bütçesini aşamaz.

## Content Security Policy (CSP)

Extension sayfaları için CSP [`wxt.config.ts`](../wxt.config.ts) içinde tanımlıdır:

| Direktif | Değer |
|----------|-------|
| `default-src` | `'self'` |
| `script-src` | `'self'` |
| `style-src` | `'self'` |
| `connect-src` | `'self'` + whitelist host'lar (VT, Abuse, URLScan, RSS, USOM) |
| `object-src` | `'none'` |
| `form-action` | `'none'` |
| `frame-src` | `'none'` |
| `frame-ancestors` | `'none'` |

### connect-src whitelist

- `https://www.virustotal.com`
- `https://api.abuseipdb.com`
- `https://urlscan.io` (catalog `origins` → CSP / `host_permissions`)
- RSS feed host'ları: katalogdan otomatik (`newsSourceAllowedOrigins()` → `wxt.config.ts`). Tam liste: [NEWS_SOURCES.md](./NEWS_SOURCES.md).
- `https://siberguvenlik.gov.tr`
- `https://internetdb.shodan.io`, `https://www.cisa.gov` (KEV listesi), `https://hashlookup.circl.lu`, `https://isc.sans.edu`, `https://www.spamhaus.org`

News kaynak yönetimi yalnızca onaylı katalog (`src/shared/news-sources.ts`) üzerinden çalışır; kullanıcı serbest URL ekleyemez. RSS host izinleri katalogdan otomatik türetilir (`newsSourceAllowedOrigins`). Detay: [NEWS_SOURCES.md](./NEWS_SOURCES.md).

URLScan Scan API otomatik tetiklenmez: yalnız popup/sidepanel içindeki açık kullanıcı onayıyla domain veya URL gönderilir ve görünürlük `unlisted` istenir. UI, tam URL'nin üçüncü tarafa gönderileceğini ve hassas query parametrelerinin kaldırılması gerektiğini bildirir. URL userinfo/credentials normalize aşamasında temizlenir; özel/rezerve IP host'ları ve IP/hash submit türleri reddedilir. Non-idempotent submit POST'u otomatik retry edilmez; başarılı UUID ve hedef en fazla 10 dakika `chrome.storage.session` dedupe kaydında tutulur, API anahtarı bu kayda yazılmaz.

VirusTotal farklı davranır: tek taramada VT'nin tanımadığı URL, analiz için **onay sorulmadan** `POST /urls` ile gönderilir ve başka VT kullanıcılarına görünebilir. `scanFullUrls` kapalıyken (varsayılan) query ve fragment önce kırpılır. Toplu taramada URL gönderilmez.

Yeni HTTP endpoint eklerken **hem CSP hem host_permissions** güncellenmelidir.

### Dev modu (`npm run dev`)

YWXT HMR, extension sayfalarında `ws://localhost:<port>` WebSocket bağlantısı açar. Bu yalnızca dev build'de geçerlidir: `build:manifestGenerated` hook'u `connect-src`'e dev sunucusunun `ws://` ve `http://` origin'lerini ekler; aynı hook `command === 'serve'` iken Vite CSS injection için `style-src 'self' 'unsafe-inline'` uygular. Production build (`npm run build`) CSP'si değişmez (`style-src 'self'`).

Dev modda content script'ler `chrome.scripting` API ile kaydedilir; sayfa IoC highlight CSS'i (`tokens.css`, `content.css`) `server:started` hook ile bu kayda eklenir. Kalıcı dev Chrome profili [`web-ext.config.ts`](../web-ext.config.ts) üzerinden yapılandırılır. Detay: [GELISTIRME.md](./GELISTIRME.md#dev-yapılandırması).

## Chrome izinleri

Manifest permissions ([`wxt.config.ts`](../wxt.config.ts)):

- `storage` — yerel yapılandırma ve cache
- `contextMenus` — sağ tık IoC tarama
- `notifications` — kuyruk/haber/context bildirimleri
- `clipboardWrite` — özet panosu kopyalama
- `alarms` — haber auto-refresh (RSS + USOM incident News kaynağı)
- `sidePanel` — side panel UI

Pre-release: gereksiz permission eklenmediğini doğrulayın.

## Content script kapsamı

- `matches`: `https://*/*` (yalnızca HTTPS)
- `runAt`: `document_idle`
- `allFrames`: **true** — ana belge + HTTPS iframe’ler (`src/entrypoints/content.ts`); her frame kendi IoC highlight / chip / panel örneğini çalıştırır
- `web_accessible_resources`: **boş** (asset sızdırma yok)
- **Highlight renkleri güvenilir sinyal değildir.** `CSS.highlights` belge düzeyinde paylaşılan
  bir kayıt; sayfa scripti `vt-ioc-*` Highlight nesnelerini okuyabilir, aralıkları başka renge
  taşıyabilir veya `--vt-hl-*` değişkenlerini ezebilir (örn. "malicious" işareti yeşil boyanır).
  Bu, Highlight API tasarımının doğal sınırıdır. Güvenilir verdict kapalı shadow root içindeki
  chip/panelde gösterilir ve `mark.state` (izole dünya JS durumu) kaynaklıdır, highlight
  üyeliğinden okunmaz.
- **SPA gezinmesi:** content script izole dünyada çalıştığı için `history.pushState` sarmalamak
  sayfanın kendi çağrılarını görmez; URL liste kapısı Navigation API `currententrychange`
  (Chrome 102+) ve mutasyon anında `location.href` karşılaştırmasıyla yeniden değerlendirilir.

## Runtime mesajlaşma güvenliği

| Kontrol | Uygulama |
|---------|----------|
| Trusted sender | `isTrustedRuntimeSender()` — `sender.id === chrome.runtime.id` |
| Context matrisi | `MESSAGE_CONTEXT_MATRIX` — mesaj tipi × gönderen context |
| Port allowlist | `ALLOWED_PORTS`: `vt-single`, `vt-batch` |
| Batch port | Yalnızca popup/options (`canConnectPort`) |
| `OPEN_UI.rescan` | Yalnızca options sayfasından kabul edilir; web sayfasındaki panel bununla tarama başlatamaz |
| Payload doğrulama | Zod şemaları + `isValidSingleScanMessage` / `isValidBatchScanMessage` |
| Payload limitleri | Tekil: 4096 char; batch: 250 satır × 4096 char |
| Content rate limit | Tab başına 10 tarama / 60 saniye |

Detay: [MESAJLASMA.md](./MESAJLASMA.md)

## Dışarı giden veriler (mağaza gizlilik beyanı için)

Yayımlanacak metin: [PRIVACY.md](./PRIVACY.md). Veri akışı değişirse ikisi birlikte güncellenir.

| Alıcı | Gönderilen | Ne zaman |
|-------|------------|----------|
| VirusTotal, AbuseIPDB, URLScan.io, abuse.ch, OTX | Taranan gösterge ve kullanıcının o servise ait anahtarı | Kaynak açık ve anahtar kayıtlıysa |
| USOM | Taranan IP, domain veya URL | Kaynak açıksa |
| Shodan InternetDB, SANS ISC, Layer3 Intel (yalnız IPv4) | Taranan IP | **Yalnızca kullanıcı kaynağı açarsa** (varsayılan kapalı) |
| CIRCL hashlookup | Taranan dosya hash'i | **Yalnızca kullanıcı kaynağı açarsa** (varsayılan kapalı) |
| VirusTotal | İsteğe bağlı VirusTotal kullanıcı adı | Kullanıcı bu alanı doldurursa; ad ve kota okunurken |
| Haber kaynakları | Hiçbir gösterge; yalnızca haber akışı indirilir | Açık haber kaynakları yenilenirken |
| Spamhaus, CISA | Hiçbir gösterge; yalnızca herkese açık liste indirilir | Kaynak açıksa ve liste 24 saatten eskiyse |

Bağlantı testi yalnızca kullanıcı başlatınca açık kaynaklara anahtarsız ve IOC'siz istek gönderir. Kaynak başına sonuç sayaçları `chrome.storage.session` içinde kalır, IOC veya adres içermez; rapor yalnızca kullanıcı kopyalarsa panoya yazılır.

Analist notları, etiketler, SIEM şablonları, sayfadan toplanan metin ve bağlantı adresleri cihazdan çıkmaz. Toplanan IOC'ler, kullanıcı seçip "Tara" dediğinde normal tarama gibi gönderilir. Notlar JSON olarak yalnızca kullanıcının kendi indirdiği dosyaya yazılır.

## API key yönetimi

| Kural | Uygulama |
|-------|----------|
| Loglama | API key'ler loglanmaz |
| TTL | Kullanıcı `vtApiKeyTtlDays` (7/14/30/60/90/180/360; varsayılan 14, `API_KEY_TTL_MS`); TTL’de `getStoredApiKeyState` secret wipe + `savedAt` marker; UI `HAS_API_KEY.expired` / popup–Options expired hint; explicit clear → `clearStoredKey` (`savedAt=0`) — UI wipe yok |
| Persist / form | SW-only vault (`SAVE_API_KEY` / `CLEAR_API_KEY`); UI presence DTO (`HAS_API_KEY`) |
| HTTP header | Yalnızca SW (`integrationRequest` authHeader) |
| Content erişimi | API key content script'e **gönderilmez** |
| Test mesajları | `TEST_INTEGRATION_CONNECTION` options/popup; keyless peer'larda `testConnection` yok |
| Storage access | `TRUSTED_CONTEXTS` access level (background startup — `ensureTrustedStorageAccessLevel()`); vault okuma/yazma erişim kısıtı uygulanamazsa fail-closed — [ADR-020](./adr/020-trusted-contexts-storage-access.md) |

## Private IP guard

Outbound VT/Abuse/URLScan ve anahtarsız kaynak IP çağrılarından önce `assertPublicRoutableIp()` çalışır:

- RFC1918 private range'ler (10.x, 172.16–31.x, 192.168.x)
- Loopback, link-local, reserved range'ler
- IPv6 mapped IPv4 (`::ffff:a.b.c.d`) ve deprecated IPv4-compatible (`::a.b.c.d`, `::7f00:1`) → IPv4 kuralları
- Uzun/sıfır dolgulu IPv6 yazımları kontrol öncesi canonical biçime çevrilir;
  interface scope (`%eth0`) içeren adresler dış servise gönderilmez.

Kaynak: [`src/core/ioc/detect.ts`](../src/core/ioc/detect.ts) — `PrivateIpError` fırlatır.

Unit test: `src/core/ioc/detect.test.ts`.

## Pre-release checklist

- [ ] `wxt.config.ts` permissions minimum gerekli set mi?
- [ ] `host_permissions` yalnızca kullanılan API host'larını içeriyor mu?
- [ ] `content_scripts.matches` gereksiz genişletilmedi mi? (`https://*/*`)
- [ ] Tüm remote endpoint'ler `https://` mi?
- [ ] `web_accessible_resources` boş mu?
- [ ] CSP `connect-src` yeni endpoint'leri içeriyor mu?
- [ ] `npm run build` hatasız tamamlanıyor mu?
- [ ] API key'ler console.log veya error mesajlarında sızmıyor mu?

## Manuel smoke test checklist

Release öncesi veya güvenlik değişikliği sonrası:

### Popup / side panel

- [ ] Tek IoC tarama (IP, domain, URL, hash) sonuç döndürüyor
- [ ] VT API key yokken anlamlı hata mesajı
- [ ] Side panel modu çalışıyor (`APPLY_UI_MODE`)
- [ ] VT quota sorgusu (`GET_VT_QUOTAS`)

### Batch tarama

- [ ] Çok satırlı liste satır bazlı sonuç veriyor
- [ ] Tamamlanma özeti ve geçmiş kaydı oluşuyor
- [ ] 250+ satır reddediliyor

### Content script

- [ ] HTTPS sayfada IoC highlight görünüyor (Options'ta etkin, Chrome 105+)
- [ ] Hover chip tıklaması tarama başlatıyor
- [ ] Blacklist / whitelist modları ve sayfa listesi çalışıyor
- [ ] Density / chip ayarları kaydedilince flicker olmadan uygulanıyor
- [ ] Options → Clear scan cache sonrası highlight renkleri pending'e dönüyor
- [ ] Rate limit aşımında hata (`errorContentScanRateLimit`)

### Options

- [ ] VT API key kaydetme ve `TEST_INTEGRATION_CONNECTION` (`integrationId: vt`)
- [ ] Abuse API key kaydetme ve `TEST_INTEGRATION_CONNECTION` (`integrationId: abuse`)
- [ ] URLScan API key kaydetme ve `TEST_INTEGRATION_CONNECTION` (`integrationId: urlscan`); historical search, domain/URL için kullanıcı onaylı `unlisted` submit/poll ve isteğe bağlı screenshot
- [ ] USOM (keyless, `#integrations/usom`): enable/disable ve rate-limit kaydı; sonuç kartında zenginleştirme görünüyor
- [ ] On-page IOC: kinds / density / chip / list mode kaydı (`#page-badges`)
- [ ] Master toggle kapalıyken appearance/lists disabled
- [ ] Whitelist + boş liste kaydı engelleniyor
- [ ] Bağlantı testi: sonuç satırları, rapor ve alan adı kopyalama; raporda anahtar ve IOC yok
- [ ] Rate limit yapılandırması kaydediliyor (Integrations → VT/Abuse/URLScan/USOM rate-limit kartı)
- [ ] Sekme geçişi ve hash deep link (`#integrations/vt`, `#copy-summary`, `#page-badges`, `#general`) çalışıyor
- [ ] Popup ayarlar düğmesi options sayfasını açıyor
- [ ] Dil değişikliği (EN/TR) popup'a yansıyor

### Context menu

- [ ] Seçili metin üzerinden tarama
- [ ] Bildirim tercihi (`vtNotifyContext`) çalışıyor

### Private IP guard

- [ ] `10.0.0.1`, `192.168.1.1` gibi IP'ler taramadan önce engelleniyor
- [ ] IPv4-compatible IPv6 (`::127.0.0.1`, `::10.0.0.1`) de engelleniyor

### Güvenlik negatif testleri

- [ ] Content script console'dan API key okunamıyor
- [ ] Farklı extension ID'den gelen mesaj reddediliyor

## Güvenlik değişikliği yaparken

1. [MESAJLASMA.md](./MESAJLASMA.md) — trust matrisini gözden geçir
2. [DEPOLAMA.md](./DEPOLAMA.md) — yeni anahtarların content'e sızmadığını doğrula
3. Bu sayfadaki smoke testleri uygula
4. [KATKI.md](./KATKI.md) PR checklist

## İlgili dokümanlar

- Mesaj protokolü: [MESAJLASMA.md](./MESAJLASMA.md)
- Entegrasyon CSP gereksinimleri: [ENTEGRASYONLAR.md](./ENTEGRASYONLAR.md)
