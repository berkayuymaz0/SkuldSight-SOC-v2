// Extension yaşam döngüsü (kurulum, başlatma) hook'ları.
// İlk kurulum varsayılanları ve her açılışta gerekli hazırlıkları yapar.

import {
  ensureNewsAutoRefreshAlarm,
} from '@/services/feeds';
import { applyStorageConfig } from '@/services/rate-limiter';
import { refreshUiModeFromStorage, UI_MODE_KEY } from '@/services/settings/uimode';
import { storageGet, storageSet } from '@/services/storage';
import { ensureVulnWatchAlarm, refreshVulnBadge } from '@/services/vulns';

import { ensureContextMenu } from './context-menu';

export { ensureTrustedStorageAccess as ensureTrustedStorageAccessLevel } from '@/services/storage-access';

// İlk kurulumda UI modu varsayılanını popup olarak ayarlar.
export async function bootstrapInstalledDefaults(): Promise<void> {
  const data = await storageGet(UI_MODE_KEY);
  if (!data[UI_MODE_KEY]) {
    await storageSet({ [UI_MODE_KEY]: 'popup' });
  }
  await refreshUiModeFromStorage();
}

// Context menüsü, rate limiter yapılandırması ve feed alarmlarını her başlangıçta hazırlar.
export async function onExtensionReady(): Promise<void> {
  void ensureContextMenu();
  await applyStorageConfig();
  await ensureNewsAutoRefreshAlarm();
  await ensureVulnWatchAlarm();
  await refreshVulnBadge();
}
