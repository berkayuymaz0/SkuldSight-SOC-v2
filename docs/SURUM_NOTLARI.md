# Sürüm Notları

## 2.5.3

### Yeni
- **Heimdal sekmesi:** CVE'leri sömürülme kanıtına göre E0–E3 arasında gösterir. Arama, ayrıntı, gelen kutusu ve takip listesi vardır. Siz "Başla" diyene kadar kapalıdır ve `heimdal-eye.site` adresine istek gitmez.
- **Bildirimler:** seçtiğiniz seviyedeki CVE'ler için tarayıcı bildirimi gelir. Takip edilen CVE'ler saatte bir kontrol edilir; seviye yükselince, CISA KEV'e girince ve KEV yama tarihi yaklaşınca haber verilir. Bildirimler Chrome 121 veya üstünü ister.
- **CVE her yerde:** Heimdal açıkken sayfalardaki CVE'ler işaretlenir ve basınca kısa kart açılır. Sayfa sekmesi CVE'leri ayrı listeler, Haberler seviyelerini gösterir; tarama kutusu ve sağ tık menüsü CVE'yi Heimdal sekmesinde açar.
- **Layer3 Intel Open API:** IPv4 adresleri için risk puanı ile proxy, VPN, Tor ve ağ bilgisi. Anahtar istemez, kapalı gelir (Options → Integrations → Anahtarsız). Yalnızca bilgi verir, hükmü değiştirmez.

### İzinler
- `heimdal-eye.site` ve `api.layer3intel.com` için site erişimi eklendi.

## 2.5.2

### Düzeltme
- ESET haber kaynağı yeniden yenileniyor. ESET blogunu `www.eset.com` adresine taşıdığı için kaynak hata veriyordu.

### İzinler
- Haber kaynağı erişimi `welivesecurity.com` yerine `eset.com` oldu.

## 2.5.1

### Hüküm ve sonuç
- VirusTotal anahtarının süresi dolduysa veya tarama durdurulduysa kart "Temiz" değil "Eksik" der. VirusTotal kapalıysa ya da anahtarı hiç girilmediyse kart, sayfa paneli ve özet "VirusTotal sorulmadı" yazar.
- Sağ tık taraması eski sonucu ekranda bırakmaz. Sayfa panelindeki "SkuldSight'ta aç" doğru göstergeyi açar.
- Özet tarama zamanını yazar; Triage özetinde her kaynak bir satırdır.

### Toplu tarama
- 12 dakikalık toplam süre sınırı kalktı. Yarıda kalan taramada biten satırlar kalır, taranmayanlar giriş alanına döner.
- USOM da sorulur. VirusTotal hız sınırında liste bekler, kota bittiğinde durur.
- Hükme göre süzme, yalnızca hatalıları yeniden tarama ve zararlı/şüpheliler için tek SIEM sorgusu eklendi.

### Sayfa sekmesi ve notlar
- Görünen metinde yer almayan bağlantı hedefleri ayrı bir grupta listelenir. Taranan satırlar işaretlenir.
- Notu olan göstergeler listelerde işaretlidir. Başka yerde değişen not sessizce ezilmez.
- Sayfa panelinden ve Sayfa sekmesinden "Bu siteyi işaretleme" seçilebilir.

### SIEM
- URL ve alan adı sorguları ana makine adını da arar. Sentinel'in kendi şablonları vardır. Gün sayısı tek ayardır; kaydedilmiş özel şablonlar değişmez.

### Ayarlar, haberler ve pano
- Anahtarların silineceği tarih görünür, son 3 günde uyarı çıkar. Reddedilen anahtar ile ağ sorunu ayrı yazılır.
- Haberler kayıtlı listeyi hemen gösterir. Haber bildirimi başlıkları yazar ve tıklanınca Haberler'i açar.
- Pano satırlarında kopyalama, hata nedeni ve yeniden tarama vardır. Geçmişi temizlemek panonun toplamlarını da siler.

## 2.5.0

### Yeni
- **Sayfa içi işaretler:** kalın yazı, satır bölme veya arama vurgusuyla bölünmüş IOC'ler artık bütün olarak işaretlenir ve taranır; önceden yalnızca bir parçası taranabiliyordu. Sayfanın ilk ve son satırlarındaki IOC'ler atlanmaz, web bileşenlerinin içindekilerde tarama düğmesi çıkar. Düğme satırın üstünde durur, sonraki yazıyı örtmez. Yaygın servisler ve sitenin kendi adı soluk görünür; temiz, şüpheli ve zararlı sonuçlar renge ek olarak farklı alt çizgi alır.
- **Sayfa sekmesi:** popup ve yan panelde Tarama ile Haberler arasındadır; açılınca açık sayfadaki IOC'leri listeler. Satıra tıklayınca IOC tekil taranır; kutular işaretlenirse seçilenler toplu taranır (en çok 250) veya kopyalanır. "Tümünü seç" yaygın alan adlarını atlar, GitHub, S3 gibi herkesin içerik koyabildiği servislerin tam adreslerini atlamaz.
- **SIEM sorgusu:** sonuç kartından Defender ve Sentinel için KQL, Splunk SPL, Sigma ve QRadar AQL sorgusu kopyalanır. Son seçilen platform düğmede kalır ve tek tıkla kopyalanır; yanındaki ok listeyi açar. Şablonlar Options → SIEM sekmesinde düzenlenir.
- **Analist notu ve etiket:** sonuç kartında yazılır, sayfa içi panelde görünür, Options → Notlar sekmesinde yönetilir (arama, dışa/içe aktarma). Pop-up kapanırsa yazılan metin tarayıcı kapanana kadar korunur. Hükmü değiştirmez; "Geçmişi temizle" notlara dokunmaz.
- **Anahtarsız kaynaklar:** Spamhaus DROP açık gelir (liste cihazda karşılaştırılır). Shodan InternetDB, CIRCL hashlookup ve SANS ISC kapalı gelir; Options → Integrations → Anahtarsız sekmesinden açılır.
- **Toplu tarama CSV'si:** "İşaretleyen kaynaklar" sütunu, hükmün hangi kaynaktan geldiğini yazar.
- **Bağlantı testi:** Options → Integrations altında; bu ağdan hangi kaynağa ulaşılabildiğini ve ulaşılamıyorsa nedenini gösterir. Rapor ve BT ekibine verilecek alan adı listesi kopyalanabilir. Anahtar veya IOC gönderilmez.

### Kurumsal ağlar
- Kısa bağlantı kopmaları ve zaman aşımları bir kez kendiliğinden yeniden denenir (VirusTotal zaman aşımı ve URL gönderimleri hariç).
- Kaynak tek bir hatadan sonra değil, art arda üç hatadan sonra atlanır; ilk atlama 30 saniye sürer.
- Kurum ağının engelleme veya giriş sayfası artık "anahtar geçersiz" ya da "kayıt yok" diye okunmaz; hata nedenini söyler.

### Düzeltme
- VirusTotal bağlantı testi, anahtar sahibinin yerine başka bir VirusTotal kullanıcısının adını gösteriyordu. Artık ad ve kota, VirusTotal ayarlarına yazılan isteğe bağlı kullanıcı adıyla okunur; ad anahtarla eşleşmiyorsa gösterilmez.

- USOM'da URL'nin alan adı sorgusu başarısız olursa sonuç artık "listede yok" değil, hata olarak görünür.
- Kaynaklardan biri hata verdiyse sayfa içi sonuç 5 dakika değil 30 saniye saklanır.
- Metni değişip eski haline dönen satırların işareti artık kaybolmaz.
- Boşluksuz çok uzun metin (ör. Çince sayfa) taranırken sayfa donmaz.
- Ayarlardaki "VirusTotal'e tam URL gönder" seçeneğinin adı "Servislere tam URL gönder" oldu; ayar öteden beri URL destekleyen tüm açık servisler için geçerliydi.

### Hüküm
- Spamhaus eşleşmesi ve CIRCL `KnownMalicious` işareti "şüpheli" sayılır. Shodan ve SANS yalnızca bilgi verir. Hiçbiri "temiz" demez.

### İzinler
- Yeni site erişimleri: `internetdb.shodan.io`, `hashlookup.circl.lu`, `www.spamhaus.org`, `www.cisa.gov`.

## 2.3.2

Modül bazlı 16-agent review bulgularının P0→P3 uygulama turu.

### Güvenlik / stuck-UI
- IPv4-compatible IPv6 (`::127.0.0.1` vb.) private bypass kapandı
- Content connect-throw ve options dashboard loading race düzeltildi
- Permalink userinfo reddi, whitelist host spoof koruması, USOM private IP assert, defang prefilter

### Scan / UX
- Phase B `error_finish` finalize; mid-stream hero/peer güncelleme
- Hydrate / merge / finalize kart sözleşmesi; abuse.ch pending early return
- Toast süresi, boot `.catch`, content badges fail-closed

### Performans / kalite
- Occupied ranges O(log k); refang O(n); lazy options dashboard; page-ioc summary decouple
- CSV Cf/BOM koruması; wire şema sıkılaştırma; history trim kota
- Docs drift (GIRIS, ADR-002, DEPOLAMA, allFrames, ProtocolMap vb.)

### Test
- `tsc --noEmit` temiz; Vitest 1155 test yeşil
