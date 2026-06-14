// Content script ayarları değiştiğinde tüm HTTPS sekmelerine güncel ayarları yayınlar.

import { z } from 'zod';

import { CONTENT_SETTINGS_KEYS, contentSettingsSchema } from '@/messaging/protocol';
import { logBackgroundError } from '@/shared/log-background-error';
import { storageGet } from '@/shared/storage-gateway';

export const CONTENT_SETTINGS_UPDATED = 'CONTENT_SETTINGS_UPDATED' as const;

export const contentSettingsUpdatedMessageSchema = z.object({
  type: z.literal(CONTENT_SETTINGS_UPDATED),
  settings: contentSettingsSchema,
});

export type ContentSettingsUpdatedMessage = z.infer<typeof contentSettingsUpdatedMessageSchema>;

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
      void chrome.tabs
        .query({ url: ['https://*/*'] })
        .then((tabs) => {
          const list = Array.isArray(tabs) ? tabs : [];
          for (const tab of list) {
            if (!tab?.id) {
              continue;
            }
            try {
              void chrome.tabs.sendMessage(tab.id, {
                type: CONTENT_SETTINGS_UPDATED,
                settings: data ?? {},
              } satisfies ContentSettingsUpdatedMessage);
            } catch {
              // Tab may not have a content script yet.
            }
          }
        })
        .catch((err) => logBackgroundError('broadcast:tabs.query', err));
    })
    .catch((err) => logBackgroundError('broadcast:storageGet', err));
}

/** Local storage değişikliklerini dinleyerek content ayar güncellemelerini yayınlar. */
export function registerContentSettingsBroadcast(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      broadcastContentSettings(changes);
    }
  });
}
