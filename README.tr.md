<div align="center">

<a href="https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn"><img src="docs/images/hero.png" alt="SkuldSight SOC tanıtım görseli: eklenti penceresi zararlı bir IP adresini gösteriyor, arkasında gösterge paneli var." width="100%"></a>

**Güvenlik analistleri için bir Chrome eklentisi. IP, alan adı, URL ve dosya özetlerini en çok 12 tehdit istihbaratı kaynağında sorgulayın, sayfadan ayrılmadan tek bir hüküm alın.**

[![Chrome Web Mağazası](https://img.shields.io/chrome-web-store/v/mjdpoecgbpenpkadhnkkogifbmmfkjnn?label=Chrome%20Web%20Store&color=34d399&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn)
[![CI](https://github.com/berkayuymaz0/SkuldSight-SOC-v2/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/berkayuymaz0/SkuldSight-SOC-v2/actions/workflows/ci.yml)
[![Lisans: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-38bdf8)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-V3-64748b)

**[Chrome'a ekle](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn)** · [Özellikler](#özellikler) · [Kaynaklar](#kaynaklar) · [Gizlilik](#gizlilik-ve-güvenlik) · [Geliştirme](#geliştirme)

[English](README.md) · Türkçe

</div>

<br>

<p align="center">
  <img src="docs/images/demo.gif" alt="Animasyon: imleç bir olay kaydındaki işaretli IP adresine gidiyor, tarama düğmesine tıklanıyor ve açılan panel VirusTotal, AbuseIPDB, USOM ve Spamhaus sonuçlarıyla Zararlı hükmünü gösteriyor." width="860">
  <br>
  <sub>İşaretli göstergenin üzerine gelin, tıklayın, hükmü okuyun. Bu sayfadaki ekranlar örnek veri içerir.</sub>
</p>

## Özellikler

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/images/result-card.png" alt="Zararlı bir IP adresinin sonuç kartı: her kaynak için bir hücre ve VirusTotal motor sayıları"></td>
    <td width="33%" valign="top"><img src="docs/images/page-tab.png" alt="Sayfa sekmesi: açık sayfada bulunan altı gösterge, ikisi seçili"></td>
    <td width="33%" valign="top"><img src="docs/images/bulk-scan.png" alt="Sekiz göstergelik bitmiş toplu tarama, her satırda bir hüküm"></td>
  </tr>
  <tr>
    <td valign="top"><b>Tek hüküm</b><br>Bütün kaynaklar aynı kartta yanıt verir. Ayrıntı için kaynağı açın veya kaydınıza eklemek için özeti kopyalayın.</td>
    <td valign="top"><b>Sayfadaki her şey</b><br>Sayfa sekmesi, açık sayfadaki göstergeleri listeler. Birine tıklayıp tarayın veya birkaçını seçip birlikte tarayın ya da kopyalayın.</td>
    <td valign="top"><b>Uzun listeler</b><br>En çok 250 göstergeyi yapıştırın veya dosya seçin. Kuyruk her kaynağın hız sınırına uyar, sonuçlar CSV olarak iner.</td>
  </tr>
</table>

### Sayfa üzerinde işaretler

Sayfa içi işaretlemeyi açtığınızda HTTPS sayfalarının metnindeki göstergeler vurgulanır. Taramadan sonra işaret, hükmü renk ve alt çizgi biçimiyle gösterir. `hxxps://` ve `evil[.]com` gibi zararsızlaştırılmış yazımlar da tanınır. Sayfanın kendi içeriği değiştirilmez.

### Cihazınızda kalan gösterge paneli

<img src="docs/images/dashboard.png" alt="Gösterge paneli: tarama toplamları, tehdit eğilimi grafiği ve gösterge türlerinin dağılımı">

### Diğer özellikler

- **SIEM sorguları.** Taranan gösterge için Defender veya Sentinel KQL, Splunk SPL, Sigma ya da QRadar AQL sorgusu kopyalayın. Son seçtiğiniz platform hatırlanır, şablonları düzenleyebilirsiniz.
- **Notlar ve etiketler.** Bir gösterge hakkındaki kararınızı kaydedin. Notlar hükmü değiştirmez; JSON olarak dışa ve içe aktarılır.
- **Tarama derinliği.** Hızlı, Detaylı ve Analist ön ayarları, ayrıntı ile API kotası arasında denge kurar.
- **Güvenlik haberleri.** Seçtiğiniz kaynakları ve USOM duyurularını Haberler sekmesinde izleyin.
- **Heimdal zafiyet takibi.** İsteğe bağlı. Bir CVE sömürülmeye başlayınca bildirim alın, karşınıza çıkan CVE'yi tarama kutusundan, sağ tık menüsünden, web sayfasından veya Sayfa sekmesinden sorgulayın, haberlerde seviyesini görün, sizi ilgilendirenleri takibe alın. [heimdal-eye.site](https://heimdal-eye.site) kullanır; siz başlatana kadar oraya hiçbir şey gönderilmez. Bildirimler için Chrome 121 veya üstü gerekir.
- **Bağlantı testi.** Kurum ağının hangi kaynakları engellediğini görün ve BT ekibi için rapor kopyalayın.
- **Açılır pencere veya yan panel**, açık veya koyu tema, Türkçe veya İngilizce.

## Kaynaklar

| Kaynak | IP | Alan adı | URL | Dosya özeti | API anahtarı | Varsayılan |
|--------|:--:|:--------:|:---:|:-----------:|--------------|------------|
| VirusTotal | ✓ | ✓ | ✓ | ✓ | Sizin anahtarınız | Açık |
| AbuseIPDB | ✓ | | | | Sizin anahtarınız | Açık |
| URLScan.io | ✓ | ✓ | ✓ | | Sizin anahtarınız | Açık |
| abuse.ch ThreatFox | ✓ | ✓ | ✓ | ✓ | Sizin anahtarınız, abuse.ch kaynakları için ortak | Açık |
| abuse.ch URLhaus | ✓ | ✓ | ✓ | | Ortak abuse.ch anahtarı | Açık |
| abuse.ch MalwareBazaar | | | | ✓ | Ortak abuse.ch anahtarı | Açık |
| AlienVault OTX | ✓ | ✓ | ✓ | ✓ | Sizin anahtarınız | Açık |
| USOM | ✓ | ✓ | ✓ | | Gerekmez | Açık |
| Spamhaus DROP | ✓ | | | | Gerekmez, cihazınızda karşılaştırılır | Açık |
| Shodan InternetDB | ✓ | | | | Gerekmez | Kapalı |
| SANS Internet Storm Center | ✓ | | | | Gerekmez | Kapalı |
| Layer3 Intel Open API | ✓ (IPv4) | | | | Gerekmez | Kapalı |
| CIRCL hashlookup | | | | ✓ | Gerekmez | Kapalı |

Anahtar isteyen bir kaynak, ancak anahtarını eklediğinizde kullanılır.

## Başlangıç

1. **[SkuldSight SOC'yi Chrome Web Mağazası'ndan kurun](https://chromewebstore.google.com/detail/skuldsight-soc/mjdpoecgbpenpkadhnkkogifbmmfkjnn).** Chrome 105 veya üstü gerekir.
2. **Ayarlar → Entegrasyonlar** bölümünde API anahtarlarınızı ekleyin. Bütün gösterge türlerini kapsadığı için VirusTotal ile başlamak en iyisidir.
3. <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> tuşlarına basın veya araç çubuğundaki simgeye tıklayın, sonra göstergeyi yapıştırın. Sayfada metin seçip sağ tık menüsünü de kullanabilirsiniz.

> [!TIP]
> Kurum ağında çok sayıda sorgu hata mı veriyor? **Ayarlar → Entegrasyonlar → Bağlantı testi** bölümünü çalıştırın. Test, API anahtarı veya gösterge göndermez.

## Gizlilik ve güvenlik

SkuldSight'ın sunucusu, kullanıcı hesabı veya telemetrisi yoktur. Tarayıcınız, açtığınız kaynaklarla doğrudan konuşur.

- **Anahtarlar** cihazınızda, Chrome'un eklenti deposunda durur ve varsayılan olarak 14 gün sonra geçersiz olur. Onları yalnızca arka plandaki service worker okur; her anahtar yalnızca kendi servisine gider.
- **Özel ve ayrılmış IP adresleri** hiçbir zaman sorgulanmaz.
- **URL'lerin** `?` veya `#` sonrasındaki kısmı sorgudan önce silinir. "Servislere tam URL gönder" ayarını açarsanız silinmez.
- **Geçmiş, notlar ve istatistikler** cihazınızda kalır.

> [!IMPORTANT]
> VirusTotal'ın tanımadığı tek bir URL'yi taradığınızda eklenti bu adresi VirusTotal'a gönderir. VirusTotal onu kullanıcıları ve iş ortaklarıyla paylaşabilir. Gizli bilgi içeren adresleri taramayın. Toplu tarama URL göndermez, yalnızca sorgular.

Ayrıntılar için [gizlilik politikasına](docs/PRIVACY.md) (İngilizce) ve [güvenlik notlarına](docs/GUVENLIK.md) bakın.

## Geliştirme

Node.js 22.13 veya üstü ve Chrome gerekir. Proje [WXT](https://wxt.dev/) ve TypeScript kullanır.

```bash
npm ci
npm run dev     # ayrı Chrome penceresi, anında yenileme
npm run build   # üretim derlemesi: .output/chrome-mv3/
```

Üretim derlemesini denemek için `chrome://extensions` sayfasını açın, Geliştirici modunu etkinleştirin ve **Paketlenmemiş öğe yükle** ile `.output/chrome-mv3/` klasörünü seçin.

| Komut | Ne yapar |
|-------|----------|
| `npm test` | Birim testleri |
| `npm run typecheck` | Tür denetimi |
| `npm run lint` ve `npm run lint:css` | Kod ve stil denetimi |
| `npm run fitness` | Mimari kurallar ([ripgrep](https://github.com/BurntSushi/ripgrep) gerekir) |
| `npm run smoke:ui` ve `npm run smoke:security` | Derlemeden sonra gerçek Chrome'da denetim |
| `npm run zip` | Chrome Web Mağazası paketi |

### Nasıl çalışır

<details>
<summary><b>Proje yapısı</b></summary>

<br>

WXT; manifest'i, izinleri ve içerik güvenliği ilkesini [`wxt.config.ts`](wxt.config.ts) ile [kaynak kataloğundan](src/shared/integrations/catalog.ts) üretir.

```
src/
  entrypoints/     # arka plan, açılır pencere, yan panel, ayarlar, içerik betiği
  background/      # service worker: mesaj işleyicileri ve başlangıç
  core/            # Chrome API'si içermez: gösterge algılama, puanlama, şemalar
  services/
    integrations/  # her kaynak için bir klasör ve _template/
    rate-limiter/  # kaynak başına sınırlar ve tarama kuyruğu
    scan/          # taramayı yürütür, yanıtları birleştirir
    feeds/         # güvenlik haberleri
    vulns/         # Heimdal: bildirimler, gelen kutusu, takip edilen CVE'ler
  messaging/       # tipli mesajlar ve gönderen denetimi
  shared/          # birden çok katmanın kullandığı kod
  content/         # sayfa işaretleri, tarama düğmesi ve panel
  ui/              # açılır pencere ve ayarlar mantığı
  i18n/            # İngilizce ve Türkçe metinler
public/styles/     # CSS
```

Klasörler arasındaki içe aktarma kurallarını `npm run fitness` denetler; bkz. [MODUL_SINIRLARI.md](docs/MODUL_SINIRLARI.md).

</details>

<details>
<summary><b>Göstergeler nasıl algılanır</b></summary>

<br>

Bir yol tek bir değeri sınıflandırır, diğeri metin içindeki göstergeleri bulur. İkisi de [`src/core/ioc/validate/`](src/core/ioc/validate) altındaki kuralları kullanır; böylece eklenti penceresi ile sayfa aynı sonucu verir.

```mermaid
flowchart LR
  A[Pencere, toplu liste, sağ tık menüsü] --> B[normalizeIocInput] --> C[detectIoc] --> V
  D[Sayfa metni] --> E[Refang, konumları koru] --> F[Öncelik sırasıyla çıkarıcılar] --> V
  V[Ortak doğrulama: alan adı, URL, IP, özet]
```

**Tek değer.** `normalizeIocInput` tırnakları siler ve zararsızlaştırılmış yazımı düzeltir. Ardından [`detectIoc`](src/core/ioc/detect.ts) URL, IP, dosya özeti, alan adı veya bilinmiyor sonucunu döndürür.

**Sayfa metni.** [`collectIocRanges`](src/core/ioc/extract/collect-ranges.ts) özgün konumları koruyarak yazımı düzeltir ve çıkarıcıları sırayla çalıştırır. Bir eşleşme aynı yerdeki sonrakileri engeller; böylece URL içindeki sunucu adı ayrıca alan adı olarak işaretlenmez.

| Öncelik | Tür | Taranır | Not |
|--------:|-----|:-------:|-----|
| 10 | E-posta | Hayır | Yalnızca metni ayırır, içindeki alan adı işaretlenmez |
| 20 | URL | Evet | Zararsızlaştırılmış yazımlar dahil HTTP(S) |
| 30 | IP | Evet | Yalnızca genel IPv4 ve IPv6 |
| 40 | Alan adı | Evet | Public Suffix List ile denetlenir; `readme.txt` gibi adlar elenir |
| 50 | Dosya özeti | Evet | MD5, SHA-1, SHA-256 |

Testler: [`collect-ranges.test.ts`](src/core/ioc/extract/collect-ranges.test.ts) ve [`detect.test.ts`](src/core/ioc/detect.test.ts).

</details>

<details>
<summary><b>İşaretler sayfada nasıl çizilir</b></summary>

<br>

İçerik betiği eşleşmeleri CSS Custom Highlight API ile boyar, yani sayfanın kendi öğelerini düzenlemez. İmlecin altındaki işaretin yanında tek bir tarama düğmesi belirir.

```mermaid
flowchart LR
  A[Sayfa değişir veya kayar] --> B[Kuyruk] --> C[Boş zamanda görünür metni tara] --> D[Göstergeleri bul] --> E[CSS vurguları]
  E --> F[İmleç işaretin üzerinde] --> G[Tarama düğmesi] --> H[Hükmü gösteren panel] --> E
```

1. **Başlangıç.** [`observe.ts`](src/content/observe.ts), işaretleme açıksa ve sayfa engelleme ya da izin listenizden geçiyorsa çalışır. HTTPS çerçevelerini ve açık shadow root'ları kapsar.
2. **Boş zamanda tarama.** Sayfanın değişen kısımları kuyrukta bekler. Önce ekrandaki metin, sonra ekranın 200 px dışına kadar olan metin taranır.
3. **Bölünmüş metni birleştirme.** Tek sözcük gibi okunan komşu metinler birlikte incelenir ([`text-runs.ts`](src/content/text-runs.ts)); böylece `evil<b>[.]</b>example.org` tek alan adı sayılır.
4. **İşaretleme.** Her eşleşme canlı bir aralık olur ([`highlight/`](src/content/highlight)). Bilinen servisler ve sayfanın kendi sitesi daha soluk gösterilir.
5. **İşlem.** Tarama düğmesi bir panel açar. Hüküm, o göstergenin bütün işaretlerini renklendirir. Sayfadaki tıklamalar çalışmaya devam eder.

| Sınır | Değer | Amacı |
|-------|------:|-------|
| `MAX_MARKS` | 600 | Bir sayfadaki işaret sayısı |
| `MAX_TEXT_NODES_PER_FLUSH` | 400 | Adım başına metin düğümü |
| `MAX_MUTATION_ROOTS_PER_FLUSH` | 60 | Adım başına değişen sayfa parçası |
| `DOMAIN_SCAN_DEBOUNCE_MS` | 120 | Tarama adımından önce bekleme |
| `SCROLL_SCAN_DEBOUNCE_MS` | 180 | Kaydırmadan sonra bekleme |
| `HOVER_CHIP_GRACE_MS` | 350 | Tarama düğmesi gizlenmeden önce bekleme |

Sabitler: [`state.ts`](src/content/state.ts). Testler: [`observe.test.ts`](src/content/observe.test.ts) ve [`marks.test.ts`](src/content/highlight/marks.test.ts).

</details>

## Belgeler

Geliştirici belgeleri Türkçedir ve [docs/README.md](docs/README.md) ile başlar. [Mimari](docs/MIMARI.md), [entegrasyon rehberi](docs/ENTEGRASYONLAR.md) ve [sürüm notları](docs/SURUM_NOTLARI.md) iyi başlangıç noktalarıdır.

## Katkı

Sorunları ve önerileri [Issues](https://github.com/berkayuymaz0/SkuldSight-SOC-v2/issues) bölümünden iletin. Pull request açmadan önce [katkı rehberini](docs/KATKI.md) okuyun ve yukarıdaki denetimleri çalıştırın. Gerçek API anahtarı veya gizli gösterge paylaşmayın.

## Lisans

[Apache Lisansı 2.0](LICENSE). Lisans, SkuldSight adı ve logosu üzerinde hak vermez.

SkuldSight SOC bağımsız bir projedir. Bağlandığı servislerle resmi bir ilişkisi yoktur ve onlar tarafından onaylanmamıştır. Servis adları sahiplerine aittir; API anahtarlarınız için servislerin kendi koşulları geçerlidir.
