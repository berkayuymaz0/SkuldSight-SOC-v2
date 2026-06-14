// Extension yaşam döngüsü (kurulum, başlatma) hook'ları.
// İlk kurulum varsayılanları ve her açılışta gerekli hazırlıkları yapar.

import {
  ensureNewsAutoRefreshAlarm,
  ensureUsomAutoRefreshAlarm,
} from '@/services/feeds';
import { applyStorageConfig } from '@/services/rate-limiter';
import { refreshUiModeFromStorage, UI_MODE_KEY } from '@/services/settings-uimode';
import { storageGet, storageSet } from '@/services/storage';

import { ensureContextMenu } from './context-menu';

// Depolamaya yalnızca güvenilir extension bağlamlarından erişilebilmesini sağlar.
export function ensureTrustedStorageAccessLevel(): void {
  try {
    const storage = chrome.storage as typeof chrome.storage & {
      configureAccessLevel?: (opts: { accessLevel: 'TRUSTED_CONTEXTS' }) => Promise<void>;
    };
    if (typeof storage.configureAccessLevel === 'function') {
      void storage.configureAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
      return;
    }
    if (
      chrome.storage.local &&
      'setAccessLevel' in chrome.storage.local &&
      typeof chrome.storage.local.setAccessLevel === 'function'
    ) {
      void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    }
  } catch {
    // Older Chrome builds may not support access levels.
  }
}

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
  ensureContextMenu();
  await applyStorageConfig();
  ensureNewsAutoRefreshAlarm();
  ensureUsomAutoRefreshAlarm();
}
