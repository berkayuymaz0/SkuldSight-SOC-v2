// Eklenti simgesine tıklandığında açılan popup arayüzünün WXT giriş noktası.
// Popup DOM'unu ve etkileşimlerini başlatmak için initPopup çağrılır.

import { initPopup } from '@/ui/popup/init';
import { logPopupError } from '@/ui/popup/helpers/safe-log';

void initPopup().catch((err) => {
  logPopupError('popup:boot', err);
});
