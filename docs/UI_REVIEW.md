# UI doğrulaması — 2026-11-13

## Kapsam

Popup/side panel ortak renderer'ı, sayfa içi işaretler ve sonuç paneli, geçmiş,
provider kartları, tema/dil ve yüklenme/hata geçişleri incelendi. Mevcut layout,
provider istek mimarisi ve izinler korundu; dependency eklenmedi.

## Düzeltilen bulgular

| Bulgu | Düzeltme |
| --- | --- |
| AbuseIPDB 25–49 skoru temiz etikete rağmen sarı; 50–74 şüpheli etikete rağmen kırmızı gösteriliyordu. | Meter aynı `abuseThreatFromScore` kararını ve mevcut severity token'larını kullanır. Eşikler değiştirilmedi. |
| Sıfır zararlı/şüpheli motor sayıları alarm renkleri taşıyordu. | Popup ve content panel sıfırları nötr gösterir; pozitif tespitler renklerini korur. |
| Sayfa içi ABU sağlayıcı etiketi her sonuçta kırmızıydı. | Sağlayıcı adı nötr renkte gösterilir. |
| Bilinmeyen/eksik verdict geçmişte veya content badge'de temiz sayılabiliyordu. | Açık `clean` dışında bilinmeyen değerler nötrdür. |
| VT motor analizi yokken veya yalnız başarısız motorlar varken temiz sonuç türetiliyordu. | En az bir undetected/harmless sonucu yoksa verdict unknown olur. |
| `unsigned`, `invalid`, `unknown` ve `corporate` gibi etiketlerde alt kelimeler yanlış renk üretiyordu. | Sözcük sınırları ve negatif imza etiketleri dikkate alınır. |
| URL path/query büyük-küçük harfleri aynı sayılıp başka URL'nin rengi değişebiliyordu. | İşaretler URL'leri cache anahtarıyla aynı kuralla karşılaştırır. |
| Yeni tarama/hata sırasında önceki highlight rengi kalabiliyordu. | Yeni taramada pending, başarısızlıkta unknown uygulanır. |
| Pending/error/disabled VT kartı eski flat istatistik ve hero verisini okuyabiliyordu. | Durum kontrolü eski veriyi engeller; başarılı geçmiş kayıtlarının slim/flat uyumluluğu korunur. |
| Eski Abuse/USOM flat verdict'i güncel canonical provider sinyalini ezebiliyordu. | Kart rengi güncel sinyal/detail üzerinden türetilir. |
| URLScan manuel tarama sonucu yalnız detay alanına yansıyordu. | Tamamlanan sonuç üst verdict, provider hücresi, rapor bağlantısı ve kopyalanan payload ile birlikte güncellenir; diğer provider'lar korunur. Eski oturum yanıtları aktif sonucu değiştiremez. |
| Sayfa içi panelde URLScan/abuse.ch birleşik verdict'e katkı yaparken görünmüyordu. | Bu kaynakların durumları mevcut compact satır düzeninde gösterilir. |
| Content ve popup motor oranlarının paydaları farklıydı. | Content toplamına confirmed-timeout ve unsupported motorlar da dahil edilir. |
| Önceki ilişki hatası sonraki secondary-only sonuçta kalabiliyordu. | İlişki hata/caption alanları her render başlangıcında temizlenir. |
| Hero'da çizilmeyen tehdit ailesi detay bölümünde de atlanıyordu. | Suggested label detayda görünür tutulur. |
| Dil değişiminde incremental shell ve aynı sayaçlı kaynak uyum metni eski dilde kalabiliyordu. | Metin/erişilebilirlik etiketleri yeniden güncellenir. |
| VT yeniden analiz düğmesi partial render ile tekrar açılabiliyordu. | Aynı IOC'nin busy durumu korunur; tekrarlı tıklama ve pending VT yeniden analiz engellenir. |
| Açık temada provider hücreleri ve detay kabuğu koyu arka plan kullanıyordu. | Mevcut açık tema surface/border renkleri uygulanır. |

## Doğrulama

- `npm test`: 130 dosya, 896 test; önceki 846 teste 50 regresyon testi eklendi.
- `npm run typecheck`, `npm run lint`, `npm run lint:css`, `npm run fitness`: başarılı.
- `npm run build`: production Chrome MV3 başarılı. Mevcut chunk boyutu,
  Zod PURE annotation ve karma static/dynamic import uyarıları devam ediyor.
- `node scripts/ui-runtime-smoke.mjs`: production paketini geçici Chrome profiline
  yükler. Popup (432 px) ve sidepanel (340 px) için iki tema/dört verdict,
  hero–provider–meter renk eşitliği, sıfır alarm sayaçları, yatay taşma ve sayfa içi
  gerçek hover/tarama akışını kontrol eder. Chrome 157 üzerinde geçti;
  yakalanmamış page error yok. Ekran görüntüleri işletim sisteminin geçici
  dizinindeki `skuldsight-ui-checks/` altında tutulur.

## Sınırlar

Chrome kontrolleri sahte provider yanıtları ve geçici anahtarla yapılır; gerçek
API kotası harcanmaz. Canlı hesap/plan farkları, tüm web sitelerinin CSS'i,
işletim sistemi ölçekleri ve her erişilebilirlik kombinasyonu bu testlerin
kapsamında değildir. Manuel URLScan sonucu açık sonuç görünümüne uygulanır;
ayrı bir kalıcı geçmiş güncelleme mekanizması eklenmedi. Gerçek provider
bulguları, eski analiz uyarısı ve olumsuz itibar gibi bağımsız sinyaller
üst verdict temiz olsa da uyarı gösterebilir; bu bilgiler gizlenmedi.

## İkinci UI turu

- Recent ve batch geçmiş listelerinde eşzamanlı yüklemelere istek kimliği eklendi.
  Geciken eski başarı/hata yanıtı daha güncel listeyi veya boş durumu değiştiremez.
- Provider detayını kapatan düğme odağı ilgili provider hücresine geri verir.
  Detay içindeki Escape önce bu detayı kapatır; ana sonuç görünümü açık kalır.
- Options onay penceresinin iç boşluğu artık backdrop sayılmaz. Gerçek dış alan
  tıklaması iptal eder; native close bekleyen Promise'i sonuçlandırır. Onay sonucu
  close olayıyla yanlışlıkla iptale dönüşmez ve odak açan kontrole döner.
- Dashboard'da USOM'un anahtar gerektirmemesi nötr gösterilir; gereksiz sarı
  yapılandırma uyarısı kaldırıldı.
- Dokuz yeni regresyon testi eklendi: `npm test` artık 132 dosyada 905 test geçirir.
  Typecheck, JS/CSS lint, fitness ve production Chrome MV3 build başarılı.
- Chrome smoke scripti provider kapatma/Escape odağı ve options dialog padding/
  backdrop davranışlarını da kontrol edecek şekilde genişletildi.

## Options yeniden tasarımı — 2026-12-22

- İki yapışkan çubuk yerine 1200 px ve üstünde sol menü, altında tek üst çubuk. Genel
  sekmesindeki çapa menüsü kaldırıldı.
- İç içe kutular ince ayraçlı satırlara indirildi; form sütunu en fazla 920 px. Metin
  boyutları yaklaşık 10–12 px'ten 12–14 px'e çıktı.
- Renk yalnız durum taşır. Sağlayıcı sekmelerindeki nokta, sağlayıcının kendi panelindeki
  bağlantı durumunu tekrarlar.
- `options/theme-overrides.css` kaldırıldı; iki tema `shared/theme.css` tokenlarından gelir.
- Sekmeler: ok, Home ve End tuşları; Tab sırasında yalnız seçili sekme. Kaydedilmemiş
  değişiklik uyarısı iptal edilirse odak seçili sekmede kalır.
- Düzeltilen hatalar: güneş ve ay ikonu birlikte görünüyordu; açık temada hata bildirimi
  okunmuyordu; haber anahtarları `aria-hidden` içindeydi; preset başlık id'leri tekrarlıydı;
  AbuseIPDB presetleri VT açıklaması gösteriyordu; boş "Hata" serisi trend toplamını kırmızı
  çiziyordu; haber tarihleri ham ISO'ydu; Türkçe uyarıda "İptal" ve "Vazgeç" yan yanaydı.
- `ui-runtime-smoke.mjs` temiz örneği AbuseIPDB skoru 10 kullanır (25+ artık şüpheli).
- Betik, kapalı shadow root içindeki düğme ve paneli `scripts/lib/closed-ui.mjs` ile okur.

## Pop-up ve yan panel yeniden tasarımı — 2026-12-22

- Options ile aynı palet ve düğmeler: `shared/theme.css`. `popup/theme-overrides.css`
  kaldırıldı.
- Başlık ve sekmeler tek ince barda; son aramalar pop-up'ın ilk ekranına giriyor.
- Sonuç kartı hükümle başlar, sonra IoC ve kaynaklar gelir. "Özeti kopyala" uzun kartta
  altta sabit kalır.
- Sekme başına tek kaydırma alanı var (`.tab-panel`); iç içe kaydırma kalktı.
- Son aramalar ve haberler kutu yerine ince ayraçlı satırdır. Renkli kaynak noktaları
  yerine kaynak adları yazılır; haber kaynağı rozet renkleri (`news-tag-hue`) kaldırıldı.
- En küçük metin 12 px.
- Düzeltilen hatalar: giriş daraltılmışken hata ve "anahtar yok" iletisi görünmüyordu; açık
  temada durum renkleri düşük kontrastlıydı ve "Temizle" kırmızıydı.

## İkinci arayüz denetimi — 2026-12-22

- **Yarım kalan toplu tarama:** Pop-up kapanır ya da tarama kesilirse biten satırları arka plan
  `batchId` ile kaydeder (`shared/scan/batch-export.ts` iki tarafta aynı kaydı üretir). Pop-up'ın
  kendi kaydı aynı id'yi kullandığı için kayıt çiftlenmez. `planned`, istenen satır sayısıdır.
- **Escape** yalnız Tarama sekmesindeki bitmiş sonucu kapatır; süren taramayı yalnız durdur düğmesi keser.
- Çarpı, saklanan son sonucu da siler. API anahtarı silmek onay ister.
- **Giriş:** virgül, noktalı virgül ve boşlukla ayrılmış listeler, yalnız her parça geçerliyse bölünür;
  tekrarlar bir kez taranır; hatalı girişte alan açık ve odakta kalır; taslak oturum belleğinde tutulur.
- Toplu tarama satırı eldeki sonucu kartta açar (`batch-line-detail.ts`); kartta IoC'nin
  yanında olduğu gibi ve tıklanamaz (`[.]`) kopyalama simgeleri var.
- Tarama ve Haberler gerçek sekmedir. Kısayol: Alt+Shift+S (`_execute_action`).
- Dil değişince bağlantı durumu ve kota, yeni istek yapılmadan yeni dilde yazılır. Haber hatası
  kaynak adlarıyla gösterilir (`failedSources`).

## Maskot — 2026-12-22

- Hazır `DemoRpgCharacter` görseli yerine projeye özgü Skuld (`public/pixel/skuld.png`): 512×128,
  32 px kare; satırlar aşağı, sağ, yukarı, sol. 16 karede dört adım turu ve bir göz kırpma var.
- Eklenti ikonu aynı karakterden: kalkan biçimli kukuleta, 16×16 ızgarada çizildi. 16, 32 ve 48 px
  tam kat büyütmedir; 128 px, Web Store için 16 px saydam kenarlıklı 96 px çizimdir.

## Son taramalar listesi — 2026-12-22

- Her kayıt tek satır: IoC, karar, zaman. Tür, etiket, kaynaklar ve tam tarih ipucu metninde.
- İlk 5 kayıt görünür; kalanı "Tümünü göster" açar. Seçim, panel açık kaldığı sürece korunur.

## Sayfa paneli, ayar formları, haberler ve dil — 2026-12-22

- **Sayfa paneli** pop-up kartının düzenini kullanır: karar ve oran, IoC ile iki kopyalama düğmesi,
  tek satır bilgi, kaynak satırları, iki işlem. En küçük metin 12 px. Panel `role="dialog"` taşır,
  karar kalıcı bir `role="status"` satırından duyurulur. Dil değişince açık panel yeniden çizilir.
- **Açık sekmeler** ayar değişikliğini artık alır; önce sayfa yenilenene kadar hiçbiri ulaşmıyordu.
- **Sayfa kuralları:** eşleşemeyecek kural eklenmez, kayıtlı olanı uyarı rengiyle gösterilir. Çok satırlı
  yapıştırma bölünür; yazılıp eklenmemiş kural kayda girer.
- Kayıt sürerken yapılan değişiklik kaydedilmemiş sayılır. Başarısız işlemler hata renginde bildirilir.
- **Haberler:** "Yeni" rozeti son ziyaretten sonra gelenleri gösterir. Okundu kayıtları yüzeyler arasında birleşir.
- **Dil:** ilk açılış tarayıcı diline uyar; tarihler arayüz dilinde yazılır; hata, toplu tarama satırları
  ve maskot balonu dil değişince yenilenir.

## Sonuç kartı, entegrasyon sekmeleri ve geçmiş — 2026-12-23

- **Geçmiş kaydı** saklandığı gibi, hiçbir sağlayıcıya sorgu göndermeden açılır. Kartta kayıt tarihi yazar;
  VirusTotal rapor yaşı bugüne göre hesaplanır. Göreli zamanlar dakikada bir yenilenir.
- **Kaynak gövdeleri** dil veya veri değişince yeniden çizilir. Dışarıdan gelen sonuç, yazılan metni silmez.
- **Bağlantı durumu:** ayarlar açılınca yalnız VirusTotal canlı sınanır (kota için); diğerleri anahtarın
  kayıtlı olduğunu yazar. Yazılıp kaydedilmemiş anahtarın testi "henüz kaydedilmedi" der ve sekme uyarısını değiştirmez.
- **Kurulum listesi** yalnız VirusTotal anahtarı yoksa görünür.
- **Yan panel** yalnız kullanıcı pop-up moduna geçince kapatılır, worker uyanınca değil.
- Eklenti güncellenince açık sayfadaki panel sayfanın yenilenmesini ister.
- **Kaynak tarihleri** okuyanın saat diliminde ve dilim adıyla yazılır (`result/format-when.ts`). USOM saat dilimi
  bildirmediği için onun tarihi geldiği gibi kalır.
- **Sonuç kartı başlığı:** karar, IoC ve kopyalama düğmeleri tek satırda akar; uzun değer sığmazsa alta kayar.
- **Haber listesi** zaman çizgisine bağlı kartlardır. Kaynak etiketinin rengi yalnız kaynağı ayırt eder
  (`shared/news-tag-hue.ts`), karar anlatmaz. Yeşil nokta ve "Yeni" etiketi son ziyaretten sonra geleni gösterir.
