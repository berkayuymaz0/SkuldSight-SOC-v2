// Content script giriş noktası — MutationObserver, badge, panel ve messaging dinleyicilerini başlatır.

export * from './panel/index';

import { CONTENT_SETTINGS_UPDATED, sendToBackground } from '@/content/send-to-background';
import type { ContentSettings } from '@/content/content-settings';

import { applyContentSettings } from '@/content/page-ioc';
import { applyContentIocSettings, registerContentUiListeners } from '@/content/observe';

/** Background'dan kullanıcı ayarlarını çeker; hazır değilse kısa süre sonra yeniden dener. */
async function loadContentSettings(retryCount = 0): Promise<void> {
  try {
    const res = await sendToBackground<{ ok?: boolean; settings?: ContentSettings }>(
      'GET_CONTENT_SETTINGS',
    );
    if (res?.ok && res.settings) {
      applyContentSettings(res.settings);
      return;
    }
  } catch {
    // Background may not be ready yet.
  }
  if (retryCount < 2) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    return loadContentSettings(retryCount + 1);
  }
  applyContentSettings({});
}

/** Sayfa yüklendiğinde UI dinleyicilerini kaydeder, ayar değişikliklerini dinler ve IoC taramasını başlatır. */
export async function startContentScripts(): Promise<void> {
  registerContentUiListeners();

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== CONTENT_SETTINGS_UPDATED) {
      return;
    }
    applyContentSettings(msg.settings);
    applyContentIocSettings();
  });

  applyContentSettings({});
  applyContentIocSettings();
  await loadContentSettings();
  applyContentIocSettings();
}
