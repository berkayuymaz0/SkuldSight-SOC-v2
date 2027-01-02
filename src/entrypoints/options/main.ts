// Ayarlar sayfasının WXT giriş noktası.
// API anahtarları, tarama profilleri ve bildirim tercihleri arayüzünü mountOptions ile bağlar.

import { mountOptions } from '@/ui/options/mount';

void mountOptions().catch((err) => {
  console.error('[SkuldSight:options:boot]', err);
});
