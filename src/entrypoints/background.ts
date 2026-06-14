// Service worker'ın WXT giriş noktası.
// Mesaj dinleyicileri, tarama servisleri ve eklenti yaşam döngüsünü bootstrap modülü üzerinden başlatır.

import '../background/bootstrap';

export default defineBackground(() => {
  // Handler kayıtları bootstrap import yan etkisiyle modül yüklenirken tamamlanır.
});
