// Content script giriş noktası — MutationObserver, highlight marks, panel ve messaging dinleyicilerini başlatır.

export * from './panel/index';

import { CONTENT_SETTINGS_UPDATED, SCAN_CACHE_CLEARED, sendToBackground } from '@/content/send-to-background';
import type { ContentSettings } from '@/content/content-settings';
import { contentSettingsUpdatedMessageSchema } from '@/shared/content-settings-message';

import { registerPageCollectListener } from '@/content/collect-page';
import { applyContentSettings } from '@/content/page-ioc';
import { applyContentIocSettings, registerContentUiListeners } from '@/content/observe';
import { clearInlineScanCache } from '@/content/panel/mount';
import { cs } from '@/content/state';

/**
 * Bumped on CONTENT_SETTINGS_UPDATED so a late GET / empty fallback cannot
 * overwrite a fresher push (GET vs UPDATED race).
 */
let contentSettingsEpoch = 0;
let contentMessageListenerBound = false;

/** Background'dan kullanıcı ayarlarını çeker; hazır değilse kısa süre sonra yeniden dener. */
async function loadContentSettings(retryCount = 0): Promise<void> {
  const epochAtStart = contentSettingsEpoch;
  try {
    const res = await sendToBackground<{ ok?: boolean; settings?: ContentSettings }>(
      'GET_CONTENT_SETTINGS',
    );
    if (res?.ok && res.settings) {
      if (epochAtStart !== contentSettingsEpoch) {
        return;
      }
      applyContentSettings(res.settings);
      return;
    }
  } catch {
    // Background may not be ready yet.
  }
  if (retryCount < 2) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    if (epochAtStart !== contentSettingsEpoch) {
      return;
    }
    return loadContentSettings(retryCount + 1);
  }
  if (epochAtStart !== contentSettingsEpoch) {
    return;
  }
  // Fail-closed defaults after retries — badges stay off until an explicit true arrives.
  applyContentSettings({});
}

/** Sayfa yüklendiğinde UI dinleyicilerini kaydeder, ayar değişikliklerini dinler ve IoC taramasını başlatır. */
export async function startContentScripts(): Promise<void> {
  registerContentUiListeners();
  registerPageCollectListener();

  if (!contentMessageListenerBound) {
    contentMessageListenerBound = true;
    chrome.runtime.onMessage.addListener((msg, sender) => {
      if (sender?.id !== chrome.runtime.id) {
        return;
      }
      if (!msg || typeof msg !== 'object') {
        return;
      }
      if (msg.type === CONTENT_SETTINGS_UPDATED) {
        const parsed = contentSettingsUpdatedMessageSchema.safeParse(msg);
        if (parsed.success) {
          contentSettingsEpoch += 1;
          applyContentSettings(parsed.data.settings as ContentSettings);
          applyContentIocSettings();
        }
        return;
      }
      if (msg.type === SCAN_CACHE_CLEARED) {
        clearInlineScanCache();
      }
    });
  }

  // Do not scan until settings arrive — avoids a default-on flash when the feature is off.
  cs.contentIocBadgesEnabled = false;
  await loadContentSettings();
  applyContentIocSettings();
}
