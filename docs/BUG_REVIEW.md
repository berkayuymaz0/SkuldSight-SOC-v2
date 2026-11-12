# Hata incelemesi — 2026-11-12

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
- Git commit/push yapılmadı. Önceki çalışma dosyaları korundu.
