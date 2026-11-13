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
