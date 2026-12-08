// Eklenti simgesine tıklandığında açılan popup arayüzünün WXT giriş noktası.
// Popup DOM'unu ve etkileşimlerini başlatmak için initPopup çağrılır.

import { initPopup } from '@/ui/popup/init';

void initPopup().catch((err) => {
  console.error('[SkuldSight:popup:boot]', err);
});
