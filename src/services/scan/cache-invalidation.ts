// Result-affecting settings invalidate both SW and existing content caches.
import { broadcastScanCacheCleared } from '@/messaging/broadcast';
import { getPlugins } from '@/services/integrations/registry';
import { INTEGRATION_ENABLED_KEY, INTEGRATION_ENABLED_KEY_LEGACY } from '@/shared/integrations/catalog';
import { API_KEY_TTL_DAYS_KEY, STORAGE_KEYS } from '@/shared/storage-keys';
import { clearScanCache } from './scan-cache';

export function registerScanCacheInvalidation(): void {
  const keys = new Set<string>([
    INTEGRATION_ENABLED_KEY, INTEGRATION_ENABLED_KEY_LEGACY,
    STORAGE_KEYS.scanPreset, STORAGE_KEYS.scanPresets, STORAGE_KEYS.scanFullUrls,
    STORAGE_KEYS.heimdallEnabled, API_KEY_TTL_DAYS_KEY,
  ]);
  // Plugin metadata covers shared abuse.ch keys and newly registered providers too.
  for (const plugin of getPlugins()) {
    if (plugin.storage?.apiKey) keys.add(plugin.storage.apiKey);
    if (plugin.storage?.apiKeySavedAt) keys.add(plugin.storage.apiKeySavedAt);
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.keys(changes).some(key => keys.has(key))) return;
    clearScanCache();
    broadcastScanCacheCleared();
  });
}
