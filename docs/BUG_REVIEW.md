# Hata incelemeleri — 2026-11-12

Aşağıdaki ilk inceleme tarihsel kayıttır. Güncel ikinci inceleme, düzeltmeler ve
kalan takip maddeleri belgenin sonundadır.

## Kapsam

`berkay-dev` üzerindeki mevcut, commit edilmemiş abuse.ch entegrasyonu korunarak
tarama politikaları, peer fan-out, sonuç birleştirme, cache, API key erişimi,
popup/side panel, geçmişten sonuç açma, content tarama akışı, mesaj gönderen
kontrolleri ve haber alarmının kritik yolları incelendi. Bu çalışma tüm olası
hataların yokluğunu veya canlı sağlayıcıların erişilebilirliğini garanti etmez.

## Düzeltilen bulgular

| Bulgu | Etki | Düzeltme ve doğrulama |
|---|---|---|
| Popup taraması VT anahtarına bağlıydı | Diğer sağlayıcılar hazır olsa da Scan çalışmıyordu | VT anahtar uyarısı bilgilendirme olarak kaldı; busy koruması korunarak global kilit kaldırıldı. Tekil tarama ve loading testleri güncellendi. |
| History yazma hatası final aktarımını kesiyordu | Side panel önceki pending sonucunda kalabiliyordu | History hatası halinde de final context aktarımı deneniyor; hata çağırana iletilerek `persistError` korunuyor. Regresyon testi final aktarımını doğruluyor. |
| Tek sağlayıcı yenilemesi eski kart alanlarını birleştiriyordu | Başarılı retry eski hata bilgisini; başarısız retry eski olumlu USOM detayını taşıyabiliyordu | Kart tamamen değiştiriliyor; başarısız yanıt eski flat detaya dönmüyor. İki regression testi eklendi. |
| Saatlik alarm her worker başlangıcında yeniden kuruluyordu | Sonraki yenileme sürekli ertelenebiliyordu | Aynı periyottaki alarm korunuyor; eksik veya eski periyotlu alarm kuruluyor. İlk kurulum, tekrar uyanma ve periyot geçişi testleri var. |
| Geçmişteki VT istatistikleri yalnız legacy alandan okunuyordu | Presentation içindeki istatistikler fallback hesaplamasında kaçabiliyordu | Mevcut presentation-first `resolveVtUiField` kullanıldı; legacy fallback korunuyor. |

## Doğrulama

- `npm test`: 116 dosyada 770 test geçti.
- `npm run typecheck`, `npm run lint`, `npm run lint:css`: başarılı.
- `npm run build`: production Chrome MV3 başarılı.
- `npm run fitness`: başarılı; legacy alan kullanım sayısı 18'den 17'ye düştü,
  sınır değiştirilmedi. Catalog drift'in 8 testi geçti.
- `git diff --check`: başarılı.

## Sınırlar ve takip

- Canlı API anahtarları kullanılmadı; API senaryoları mevcut mock testleriyle doğrulandı.
- Gerçek Chrome'da worker uyku/uyanma döngüsü boyunca saatlik alarmın çalışması,
  birden çok açık UI yüzeyinin eşzamanlı taramaları ve gerçek storage kota hataları
  ayrıca uçtan uca gözlemlenmelidir.
- Content tarafındaki sayfa ömrü boyunca tutulan sonuç cache'i ve farklı taramaların
  ortak context storage kaydını paylaşması ilave dayanıklılık incelemesine uygundur.
- Build'deki büyük chunk ve statik/dinamik import uyarıları performans borcu olarak
  devam ediyor. Dependency sürümleri değiştirilmedi; bağımlılık zafiyet taraması yapılmadı.
- İlk inceleme sırasında Git commit/push yapılmadı; bu çalışma daha sonra
  `b68cd9c` commit'iyle yayınlandı.

## İkinci derin inceleme

Başlangıç: temiz `berkay-dev`, `b68cd9c`. Bu turda tarama yaşam döngüsü,
eşzamanlılık, iptal, provider hata izolasyonu, cache ve sonuç doğruluğu incelendi.
Yeni mimari, dependency, permission veya provider API değişikliği yapılmadı.

### Takip edilen execution path'leri

- Content: `content/inline-scan.ts` → `shared/scan/port-session.ts` →
  `background/handlers/ports.ts` → `services/scan/with-side-effects.ts` →
  `orchestrator.ts` → `fan-out.ts` → kayıtlı provider'lar.
- Popup: `ui/popup/scan/single-scan.ts` → `port-client.ts` → aynı streaming servis.
  Sonuçlar `presentation.cards` ile UI'ya taşınır. Background ayrıca kırpılmış
  context kaydını yazar; side panel bunu `copy-summary-ui.ts` üzerinden tüketir.
- İptal: port kapanışı / AbortSignal → provider iptali → bekleyen kartların
  terminal duruma çevrilmesi. Final history yazımı ve context aktarımı ayrı
  yan etkilerdir; aralarındaki await noktaları yarış koşulları için incelendi.
- VT yeniden analiz: `render-card.ts` → `VT_REANALYZE` → sync provider sonucu →
  `merge-reanalyze-peers.ts` ile önceki async kartların korunması.
- Cache: background `services/scan/scan-cache.ts` ve content
  `content/panel/mount.ts`; ayar/key değişikliği temizleme mesajları ve TTL.

### Doğrulanan ve düzeltilen sorunlar

| Öncelik | Sorun / kullanıcı etkisi | Düzeltme ve regresyon kapsamı |
|---|---|---|
| P1 | URL cache anahtarı tüm URL'yi küçük harfe çeviriyordu; farklı path/query aynı sonucu kullanabiliyordu | URL büyük/küçük harfi korunuyor; domain/hash normalizasyonu değişmedi. Ayrık anahtar testi var. |
| P2 | Content cache sayfa ömrü boyunca eski verdict'i tutabiliyordu | Background ile aynı süre olan 5 dakika TTL eklendi; mevcut 50 kayıt sınırı korundu. Sınır, süre dolumu ve okumanın TTL uzatmaması test edildi. Boyanmış eski işaretler otomatik zamanlayıcıyla temizlenmez; cache kontrolü tekrar erişimde yapılır. |
| P1 | Cache'teki başka IOC'ye geçince önceki canlı tarama veya gecikmiş worker uyanışı paneli tekrar değiştirebiliyordu | Cache hit de generation artırır ve eski portu kapatır. İki geçiş senaryosu test edildi. |
| P1 | Eski content/popup taramasının geç final'i, iptali veya hatası yeni IOC'nin ortak sonucunu değiştirebiliyordu | Worker içinde tarama sahipliği ve sıralı context yazımı eklendi. Yavaş yazı, geç final, iptal ve beklenmeyen hata yarışları test edildi. Her iki başarılı taramanın history kaydı korunur. |
| P2 | Başarısız ilk provider sırasında diğer pending kartlar context storage'a taşınmıyordu | Hatalı payload da kırpılmış presentation ve IOC taşır; UI pending kartları render eder. Storage ve UI testleri var. |
| P2 | Aktif popup/batch taraması dış context olaylarıyla değişebiliyor; eski watchdog geçmişten açılan yeni sonucu silebiliyordu | Yerel port sahipliği, scan session ve gösterilen payload kontrolü eklendi. Yeni history sonucu üzerindeki eski watchdog etkisi önce başarısız testle üretildi. |
| P2 | Provider'ın senkron throw'u tüm streaming taramayı kesebiliyor; AbortSignal'i yok sayan provider iptalde timeout'a kadar bekletiyordu | Lookup Promise sınırına alındı; ana iptal sinyali race'e katıldı. Sağlıklı peer'in tamamlanması ve gecikmeden iptal test edildi. |
| P1 | Yeniden analizde eski Abuse verdict/slot yeni kartın üzerine dönebiliyor; unknown veya hatalı kartlar aggregate'i yanlış etkiliyordu | Yeni/canonical kartlar öncelikli; yalnız başarılı ve bilinen verdict'ler birleştirilir. Unknown korunur; eski flat alanlar canonical kartları geçersiz kılamaz. |
| P2 | İç `scanResult.byIntegration` verisi presentation yanında history/context içine de kopyalanıyordu | Storage DTO'dan iç scanResult çıkarıldı. Presentation korunması ve kaynak nesnenin değişmemesi test edildi. |
| P2 | Geçersiz veya başarısız sağ tık taramasında sonuç/bildirim akışı eksikti; beklenmeyen hata ayrı bir storage yazarı kullanıyordu | Terminal hata aynı yan etki ve sahiplik akışından geçiyor. Geçersiz IOC, skipPersist, hata bildirimi ve eski context hatası test edildi. |
| P3 | Worker wake mesajı reddedilince `.finally()` üzerinden işlenmemiş Promise rejection oluşabiliyordu | Best-effort wake başarısı ve hatası aynı devam callback'ine yönlendirildi; reddedilmiş wake testi var. |

### Doğrulama

- `npm test`: 120 dosyada 794 test; önceki 770 teste 24 regresyon testi eklendi.
- `npm run typecheck`, `npm run lint`, `npm run lint:css`: başarılı.
- `npm run build`: production Chrome MV3 başarılı.
- `npm run fitness`: başarılı; legacy UI alan sayısı mevcut 17 sınırında.
- `git diff --check`: başarılı. Bu ikinci tur için commit/push yapılmadı.

### Kalan teknik borç ve runtime doğrulaması

- **Ortak context kaydının tüketilmesi:** worker yazıları artık sıralı; ancak
  `copy-summary-ui.ts` final tüketiminde storage kaydını koşulsuz kaldırıyor.
  Farklı UI süreçlerinin remove/set işlemleri atomik değil. İki açık UI yüzeyiyle
  gecikmiş silmenin daha yeni kayda etkisi ayrıca test edilmeli; bu turda tüketici
  protokolü değiştirilmedi.
- **Session intent:** `shared/scan/session-intent.ts` tek slot kullanıyor ve
  tamamlanan her tarama slotu siliyor. Paralel taramalar için sahiplik yok.
  Şu an ürün kodunda bu kaydı okuyan tüketici bulunmadı; gelecekte buradan resume/
  cancel yapılacaksa tarama kimliği ve sahiplik gerekir.
- **Yan etki seçenekleri:** streaming `persistFinalScanResult` içinde
  `persistSingleScanSuccess` history ile analytics'i beraber yazar; `skipRecent`
  ve `skipAnalytics` birbirinden tamamen bağımsız uygulanmıyor. Mevcut BatchFast
  ikisini beraber kapatıyor; ayrı ayrı kullanılmadan önce sözleşme netleştirilmeli.
- Gerçek Chrome'da worker sonlandırma/yeniden uyanma, iki sekmeden eşzamanlı scan,
  kullanıcı Stop işlemi ve gerçek storage kota hataları uçtan uca doğrulanmalı.
  Mock testleri Chrome süreç yaşam döngüsünü taklit etmez.
- Manifest'in bildirdiği `minimum_chrome_version: 105` ile kullanılan modern
  `AbortSignal.any` / sidePanel API'lerinin uyumu hedeflenen eski Chrome üzerinde
  ayrıca kontrol edilmeli; bu turda desteklenen sürüm politikası değiştirilmedi.
- Canlı API anahtarı/ücretli kota kullanılmadı. Gerçek URLScan submit/poll,
  provider 429 davranışı, ekran görüntüsü endpoint'inin redirect davranışı ve
  PRODAFT/USOM sitelerinin güncel yanıtları bu turun runtime doğrulamasına dahil değil.
- Mevcut büyük chunk ve statik/dinamik import uyarıları sürüyor. Dependency
  sürümleri ve lockfile değişmedi; ayrıca dependency zafiyet taraması yapılmadı.
