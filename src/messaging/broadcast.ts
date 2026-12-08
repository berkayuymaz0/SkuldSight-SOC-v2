// Content script ayarları değiştiğinde tüm HTTPS sekmelerine güncel ayarları yayınlar.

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

function queryHttpsTabs(): Promise<chrome.tabs.Tab[]> {
  return chrome.tabs.query({ url: ['https://*/*'] }).then((tabs) => (Array.isArray(tabs) ? tabs : []));
}

/** İzlenen storage anahtarları değiştiyse güncel ayarları tüm HTTPS sekmelerine iletir. */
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
    .then((data) => {
      void queryHttpsTabs()
        .then((tabs) => {
          for (const tab of tabs) {
            if (!tab?.id) {
              continue;
            }
            try {
              void chrome.tabs
                .sendMessage(tab.id, {
                  type: CONTENT_SETTINGS_UPDATED,
                  settings: data ?? {},
                } satisfies ContentSettingsUpdatedMessage)
                .catch(() => {
                  // Tab may not have a content script yet.
                });
            } catch {
              // Tab may not have a content script yet.
            }
          }
        })
        .catch((err) => logBackgroundError('broadcast:tabs.query', err));
    })
    .catch((err) => logBackgroundError('broadcast:storageGet', err));
}

/** SW scan cache temizlendiğinde content inline cache'i de geçersiz kılar. */
export function broadcastScanCacheCleared(): void {
  void queryHttpsTabs()
    .then((tabs) => {
      for (const tab of tabs) {
        if (!tab?.id) {
          continue;
        }
        try {
          void chrome.tabs.sendMessage(tab.id, { type: SCAN_CACHE_CLEARED }).catch(() => {
            // Tab may not have a content script yet.
          });
        } catch {
          // Tab may not have a content script yet.
        }
      }
    })
    .catch((err) => logBackgroundError('broadcast:scanCacheCleared', err));
}

/** Local storage değişikliklerini dinleyerek content ayar güncellemelerini yayınlar. */
export function registerContentSettingsBroadcast(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      broadcastContentSettings(changes);
    }
  });
}
