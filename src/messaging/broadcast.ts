// Content script ayarları değiştiğinde açık sekmelere güncel ayarları yayınlar.

import {
  CONTENT_SETTINGS_UPDATED_TYPE,
  contentSettingsUpdatedMessageSchema,
  type ContentSettingsUpdatedMessage,
} from '@/core/schemas/content-settings';
import { CONTENT_SETTINGS_KEYS } from '@/shared/storage-keys';
import { logBackgroundError } from '@/shared/log-background-error';
import { storageGet } from '@/shared/storage-gateway';

export const CONTENT_SETTINGS_UPDATED = CONTENT_SETTINGS_UPDATED_TYPE;
export const SCAN_CACHE_CLEARED = 'SCAN_CACHE_CLEARED' as const;

export { contentSettingsUpdatedMessageSchema };
export type { ContentSettingsUpdatedMessage };

/**
 * Sends to every tab that may hold the content script. A `url` filter must not be used here:
 * without the "tabs" permission it matches only our API hosts, so ordinary pages would never
 * hear about a change. Tabs whose address is visible and not HTTPS are skipped.
 */
async function sendToContentTabs(message: object, logTag: string): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id === undefined || (tab.url && !tab.url.startsWith('https://'))) {
        continue;
      }
      void chrome.tabs.sendMessage(tab.id, message).catch(() => {
        // Tab has no content script.
      });
    }
  } catch (err) {
    logBackgroundError(logTag, err);
  }
}

/** İzlenen storage anahtarları değiştiyse güncel ayarları açık sekmelere iletir. */
export function broadcastContentSettings(changes: Record<string, chrome.storage.StorageChange>): void {
  if (!changes || typeof changes !== 'object') {
    return;
  }
  const relevant = CONTENT_SETTINGS_KEYS.some((key) =>
    Object.prototype.hasOwnProperty.call(changes, key),
  );
  if (!relevant) {
    return;
  }
  void storageGet([...CONTENT_SETTINGS_KEYS])
    .then((data) =>
      sendToContentTabs(
        { type: CONTENT_SETTINGS_UPDATED, settings: data ?? {} } satisfies ContentSettingsUpdatedMessage,
        'broadcast:contentSettings',
      ),
    )
    .catch((err) => logBackgroundError('broadcast:storageGet', err));
}

/** SW scan cache temizlendiğinde content inline cache'i de geçersiz kılar. */
export function broadcastScanCacheCleared(): void {
  void sendToContentTabs({ type: SCAN_CACHE_CLEARED }, 'broadcast:scanCacheCleared');
}

/** Local storage değişikliklerini dinleyerek content ayar güncellemelerini yayınlar. */
export function registerContentSettingsBroadcast(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      broadcastContentSettings(changes);
    }
  });
}
