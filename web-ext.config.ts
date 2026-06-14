import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { defineWebExtConfig } from 'wxt';

// Dev Chrome profili — docs/GELISTIRME.md#dev-yapılandırması
const chromeProfile = resolve('.wxt/chrome-profile');
mkdirSync(chromeProfile, { recursive: true });

// Dev Chrome ayrı pencerede açılır; profil .wxt/ altında kalıcı tutulur.
// Böylece chrome.storage.local (API key, geçmiş, ayarlar) npm run dev
// yeniden başlatıldığında silinmez.
export default defineWebExtConfig({
  keepProfileChanges: true,
  chromiumProfile: chromeProfile,
});
