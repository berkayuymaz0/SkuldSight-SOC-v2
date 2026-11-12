# Güvenlik incelemesi — 2026-11-13

## Kapsam ve yöntem

Başlangıç: temiz `berkay-dev`, `d033d0b`. Kaynak kodundaki mesaj/port yetkilendirmesi,
API key okuma–saklama–kullanma yolları, HTTP çağrıları, IOC doğrulaması, DOM/link
sink'leri, haber parsing, screenshot, CSV export ve production manifest incelendi.
Bulgu testleri gerçek provider anahtarı kullanmadan mock HTTP ve mevcut Vitest
altyapısıyla çalıştırıldı. npm registry güvenlik verisi ayrıca sorgulandı.

Tehdit modeli: sayfa/IOC/provider metinleri güvenilmez; background ayrıcalıklı.
Normal web sayfası kendi başına `sender.id` veya extension sayfası URL'sini
taklit edemez. Provider'ın yönlendirme/yanıtının bozulması ve hassas HTTP
hatalarının başka extension yüzeylerine taşınması ayrıca değerlendirildi.

## Bulgular ve düzeltmeler

### 1. Anahtarlı HTTP isteklerinde redirect sınırı — yüksek, koşullu sızıntı riski

VT, AbuseIPDB ve URLScan ortak HTTP çağrıları varsayılan redirect davranışını
kullanıyordu; screenshot açıkça `follow` seçiyordu. `x-apikey`, `Key`, `API-Key`
gibi özel header'ların otomatik silineceği varsayılamaz. Kullanılabilir bir
provider redirect'i ve tarayıcının izin/CORS/CSP koşulları gerekir; gerçek bir
anahtar sızıntısı gözlenmedi. [Fetch standardındaki redirect kuralları](https://fetch.spec.whatwg.org/#http-redirect-fetch).

`services/http-client.ts` artık anahtarlı hedefin HTTPS origin'ini ilgili provider
kataloğuyla eşleştirir, userinfo'yu reddeder ve redirect'i kapatır. Cookie ve
referrer gönderimi kapalıdır. `urlscan/screenshot.ts` de redirect'i reddeder.
Yanlış host, host suffix saldırısı, HTTP downgrade, userinfo ve başka provider'a
yanlış anahtar bağlanması negatif testlerle kontrol edildi.

### 2. Ham hata nesnesinin loglanması — orta, tanılama verisi ifşası

`log-background-error.ts` hem `error.message` hem tüm hata nesnesini konsola
yazıyordu. HTTP istemcisi hataları Request/options/header veya cause taşıyabilir.
Bu, otomatik uzaktan sızdırma değildir; DevTools/log paylaşımı üzerinden
secret/özel IOC bilgisinin açığa çıkma riskidir.

Logger yalnız sabit hata kategorisini ve geliştiricinin çağrı etiketi bilgisini
yazar. Ortak HTTP katmanı transport hatasını yeni, Request/cause içermeyen bir
hataya dönüştürür; timeout/abort sınıflandırmasını korur. HTTP hata gövdesinde
birebir yankılanan mevcut auth key, JSON parse edilmeden maskelenir. Kodlanmış
veya parçalanmış tüm olası secret yansımalarını yakalayan genel bir DLP sistemi
olduğu iddia edilmez.

### 3. IPv6 yazımıyla özel IP politikasını atlama — orta, gizlilik

Örneğin `0:0:0:0:0:0:0:1` ve `0:0:0:0:0:ffff:127.0.0.1` kısa karşılıklarının
yasak kontrolüne girmiyordu. Etki, özel/rezerve IOC'nin dış TI servisine
gönderilebilmesidir; extension'ın yerel servise doğrudan istek yaptığı bir SSRF
olarak sınıflandırılmadı.

Mevcut `core/ioc/validate/ip.ts` içinde IPv6 canonical normalizasyonu eklendi.
Loopback, unspecified, mapped private IPv4, sıfır dolgulu documentation/NAT64
biçimleri ve scope identifier reddi test edildi. Public IPv6 ve public mapped
IPv4 desteği korunuyor. Bu denetim DNS çözümlemesi yapmaz; private IP'ye çözünen
bir public domain hakkında garanti vermez.

### 4. Mesaj allowlist'inde kesinlik eksikleri — düşük / savunma güçlendirmesi

Extension sayfa yolu `endsWith('/options.html')` gibi eşleşiyordu. Artık yalnız
tanımlı tam pathname kabul edilir. Matris lookup'ı `constructor`, `toString`,
`__proto__` gibi miras alınan Object alanlarını reddeder; bunlar önceden
`.includes` çağrısını hata ile kesebiliyordu. Yetkili sayfa dışında API key
yazma veya batch port izni kazanılamadığı test edildi. Mevcut repoda saldırganın
kontrol ettiği bir nested extension HTML sayfası tespit edilmedi; bu nedenle
doğrulanmış web-to-extension privilege escalation iddiası yoktur.

### 5. Ortak dış link helper'ında şema kontrolü eksikliği — savunma güçlendirmesi

`applySafeExternalLink` yalnız target/rel ekliyordu. Artık ortak URL doğrulamasını
kullanıyor; HTTP(S) dışı veya userinfo içeren adresleri `#` yapıyor.
`javascript:`, `data:`, `file:`, protocol-relative ve credential URL testleri
eklendi. İncelenen mevcut report link yollarının çoğu zaten provider özelinde
doğrulanıyordu; kullanıcıya ulaşan çalışan bir XSS exploit'i tespit edilmedi.

## Bağımlılıklar

İlk npm audit: **35 etkilenen paket kaydı** (3 critical, 13 high, 18 moderate,
1 low). Bunlar 35 bağımsız exploit anlamına gelmez; transitif zincirler aynı
advisory nedeniyle ayrı kayıtlara girebilir. Son audit: **0** (prod + dev).

- Mevcut sürüm aralıklarında güvenlik düzeltmeleri `npm audit fix --ignore-scripts`
  ile alındı; `--force` kullanılmadı. Zod 4.6.7 ve Vite 7.3.8 dahil lockfile yenilendi.
- WXT 0.20.27 → 0.21.5: eski geliştirme aracı bağımlılık zincirini güncelledi.
- Vitest/coverage 4.1.10 → 4.1.12; Happy DOM 20.11.0 → 21.0.4.
- WXT test import'ları `wxt/testing/fake-browser` oldu. Önceden transitif gelen
  `@types/webextension-polyfill` açık devDependency olarak tanımlandı.
- Lint araçları hâlâ etkilenen minimatch 10 istediğinden `minimatch: ^11.0.1`
  override'ı eklendi (çözümlenen 11.0.8). Upstream lint araçları güvenli sürüme
  geçtiğinde kaldırılmalı. [Üreticinin DoS advisory'si](https://github.com/isaacs/minimatch/security/advisories/GHSA-g3hv-75wg-m249).

Lockfile diff'inin büyüklüğü, eski geliştirme bağımlılıklarının kaldırılmasından
kaynaklanır. npm audit sonucu bilinen registry bildirimleriyle sınırlıdır;
bundled kod veya henüz duyurulmamış açıklar için garanti değildir.

## İncelenen diğer sınırlar

- Mesajlarda extension ID + context matrisi, portlarda allowlist ve Zod boyut
  sınırları var. Content source/rate limit istemcinin `source` alanından değil,
  sender bağlamından türetiliyor. Content API-key save/clear, URLScan submit veya
  batch yetkisine sahip değil.
- Vault adı kriptografik şifreleme anlamına gelmiyor: anahtarlar yerel Chrome
  storage'da, TTL ile saklanıyor. `TRUSTED_CONTEXTS` content erişimini kısıtlıyor;
  aynı extension'ın ayrıcalıklı UI süreçleri ayrı bir OS güven sınırı değil.
  [Chrome storage erişim modeli](https://developer.chrome.com/docs/extensions/reference/api/storage).
- Content ayarları ve broadcast payload'ları allowlist kullanıyor. İncelenen
  kodda secret'ın content ayarlarına eklenmesi görülmedi.
- Dinamik provider/haber alanları textContent veya React metni olarak render
  ediliyor. Bulunan innerHTML kullanımları boşaltma veya sabit preset template'i.
- RSS yalnız katalog endpoint'lerinden çekiliyor, yanıtı boyut sınırlı. Screenshot
  UUID, MIME magic bytes ve 2 MB sınırıyla kontrol ediliyor. CSV export'ta formül
  prefix koruması var.
- Production MV3 manifest doğrulandı: yeni permission yok; `web_accessible_resources`
  boş, `externally_connectable` yok, script-src self, object/frame-src none.
  Content script HTTPS sayfalarda çalışıyor; bu mevcut geniş sayfa erişimidir.
- Git takibinde `.env*`, `.pem`, `.key`, `.p12` dosyası görülmedi. Bu kontrol
  tüm geçmiş commit'lerde kapsamlı secret taraması yerine geçmez.

## Doğrulama ve takip

- `npm test`: **123 dosya, 826 test** başarılı; 32 yeni güvenlik regresyon testi.
- `npm run typecheck`, `npm run lint`, `npm run lint:css`, `npm run fitness`: başarılı.
- `npm run build`: production Chrome MV3 başarılı.
- Yeni WXT ile tarayıcı açmadan localhost dev server başlatma/kapatma smoke testi.
- `npm audit --json --ignore-scripts`: 0 bildirim; `git diff --check` temiz.
- Gerçek anahtar, gerçek kötü amaçlı hedef ve kullanıcı profiliyle canlı saldırı
  testi yapılmadı. URLScan screenshot endpoint'i redirect gerektirirse artık
  kontrollü hata verir; izin verilen bir redirect mekanizması ayrıca tasarlanmalıdır.
- İlk turda açık kalan storage access-level readiness konusu aşağıdaki ikinci
  incelemede giderildi; başarılı erişim kısıtı gerçek Chrome'da da kontrol edildi.
- Production bundle boyutu ve Zod'un PURE annotation build uyarıları devam ediyor;
  build hatası değil. Otomatik tarayıcı açılışı ve gerçek UI smoke testi yapılmadı.
- Değişiklikler `berkay-dev` üzerinde yereldir; bu güvenlik turunda commit/push yapılmadı.

## İkinci inceleme — komut çalıştırma ve veri sızıntısı

Önceki turdaki yerel değişiklikler korunarak kaynak kod ve geliştirme script'leri
yeniden incelendi. Bu bölüm güncel sonuçları içerir.

### Yeni doğrulanan bulgular

| Bulgu | Etki | Düzeltme |
|---|---|---|
| Light DOM tarama düğmesi sentetik click kabul ediyordu | Host sayfa script'i kullanıcı tıklaması olmadan API-backed scan başlatabilir, kota tüketebilir ve üretilen sayfa-içi sonucu okuyabilirdi | Hover/scan, panelden UI açma ve panoya kopyalama yolları `Event.isTrusted` kontrolü kullanır. Sentetik `.click()` ve `dispatchEvent()` testleri eklendi. |
| Vault çağrıları storage erişim kısıtını beklemiyordu | İlk kurulum/worker başlangıcı sırasında kısıt tamamlanmadan key okuma/yazma başlayabiliyor; API rejection sessiz kalıyordu | Startup ve vault aynı Promise'ı paylaşır; read/save/clear kısıt tamamlanmadan ilerlemez. API yoksa veya reddedilirse secret işlemi hata verir. Dinleyiciler senkron kaydedilmeye devam eder. |
| Ortak JSON HTTP katmanında body sınırı yoktu | Header geldikten sonra büyük veya bitmeyen gövde bellek/CPU ve tarama kuyruğu baskısı yaratabiliyordu | Ortak okuyucu decoded body'yi 8 MiB, okuma süresini 15 saniye ile sınırlar; timeout/abort/taşmada stream iptal edilir. URLScan submit aynı okuyucuyu kullanır. |
| Retry-After üst sınırı yoktu | Çok büyük değer, aşırı beklemeye veya timer taşmasına yol açabiliyordu | Provider'ın mevcut backoffMaxMs bütçesi uygulanır; taşma regresyon testi var. |

Storage API hata testleri, Chrome reddettiğinde veya API eksik olduğunda yeni key
read/write yapılmadığını doğrular. Bu, tarayıcının kendi storage korumasının yerini
almaz; daha önce saklanan anahtarların tarayıcı/OS düzeyinde şifrelenmesi veya
ele geçirilmiş ayrıcalıklı extension süreçlerinden korunması iddiası yoktur.

### Shell ve injection incelemesi

- Extension runtime kaynaklarında `eval`, `new Function`, child_process,
  nativeMessaging veya IOC'den shell komutu oluşturan bir yol bulunmadı.
  Regex'in `.exec()` metodu komut çalıştırma olarak sınıflandırılmadı.
- Fitness script'lerindeki `spawnSync('rg', args)` shell açmadan argüman dizisi
  kullanıyor. Store asset mock script'i `openssl`'ı sabit argümanlarla çalıştırıyor;
  bu yollar runtime IOC girdisi almıyor. İncelenen yollarda shell injection açığı
  doğrulanmadı.
- `$()`, backtick, `;`, `&&`, PowerShell ve HTML/script örnekleri yalnız test verisi
  olarak kullanıldı; hiçbir shell payload'ı çalıştırılmadı. IOC detector bunları
  tek başına IOC olarak reddediyor. Gerçek bir URL içinde bulunan karakterler ise
  komut olarak yorumlanmayan veri olarak kalır.
- Mevcut CSV formula/DDE koruması ve provider query/URL oluşturma yolları incelendi;
  mevcut testler başarılı. CSV dosyası gerçek Excel/Sheets içinde çalıştırılmadı.

### Gerçek Chrome güvenlik smoke testi

Tekrar çalıştırma: önce `npm run build`, sonra
`node scripts/security-runtime-smoke.mjs` (Chrome kurulu olmalı).

Test headless Chrome **157.0.8103.78** üzerinde, geçici boş profil ve yerel/mock
HTTPS fixture ile çalıştı. Tüm TI provider'ları kapalı, kaydedilen key yalnız
`runtime-test-dummy-not-a-real-key` test metniydi. Kullanıcı profili açılmadı.

Doğrulananlar:

1. Host sayfanın `.click()` / `dispatchEvent()` çağrıları sıfır scan portu açtı.
2. Playwright'ın gerçek tarayıcı girdisiyle yaptığı tıklama tam bir scan portu açtı.
3. Content script'in gerçek isolated world'ünde `chrome.storage.local.get('vtApiKey')`
   çağrısı Chrome tarafından reddedildi.

Repo içindeki script geçici profili kapanışta temizler. Gerçek provider isteği,
gerçek key veya kötü amaçlı hedef submission'ı kullanılmaz. Chrome API rejection
senaryoları unit testlerde, başarılı storage erişim kısıtı ise bu runtime testinde
doğrulandı.

### Güncel doğrulama ve sınırlar

- Bu turda 20 regresyon testi daha eklendi: **126 dosyada 846 test başarılı**.
- Typecheck, lint, CSS lint, fitness ve production Chrome MV3 build başarılı.
- Güncel npm audit: **0 bilinen bildirim**. Bu turda ek dependency güncellemesi gerekmedi.
- Build'in mevcut chunk boyutu/Zod annotation uyarıları sürüyor.
- Sayfa-içi kartlar Light DOM'da olduğundan kullanıcı tarafından açılmış kartların
  görünür sonuçları host sayfa tarafından okunabilir. Bu mimariyi gizli bir UI
  güven sınırı olarak değerlendirmeyin; hassas sonuçlar için popup/side panel
  kullanılmalıdır. Sentetik tetiklemeyi engellemek clickjacking'i veya kullanıcıyı
  gerçek tıklamaya kandırmayı tümüyle çözmez.
- DNS rebinding, gerçek provider'ın hatalı davranışı ve tarayıcı/OS ele geçirilmesi
  bu kontrollü testin kanıtladığı sınırın dışındadır. Gerçek key sızıntısı veya
  başarılı uzaktan komut çalıştırma gözlenmedi.
- Commit/push yapılmadı; tüm düzeltmeler ve raporlar `berkay-dev` üzerinde yerel.
