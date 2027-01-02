// Background service worker'ın ana kurulum modülü.
// Handler kayıtları, lifecycle dinleyicileri ve servis başlatmalarını tek yerden toplar.

import { registerContentSettingsBroadcast } from '@/messaging/broadcast';
import { registerContentScanRateLimitCleanup } from '@/messaging/sender-guards';
import { initAnalytics } from '@/services/analytics';
import { registerScanCacheInvalidation } from '@/services/scan/cache-invalidation';
import { ensurePluginsRegistered } from '@/services/integrations/register-all';
import { registerQueueNotifyHandler } from '@/services/rate-limiter';
import { initSettingsUiMode } from '@/services/settings/uimode';
import { logBackgroundError } from '@/shared/log-background-error';
import { reclaimOrphanScanIntent } from '@/shared/scan/session-intent';
import { maybeNotifyIntegrationQueued } from '@/background/notifications';

import { registerFeedAlarms } from './handlers/alarms';
import { registerContextMenuHandler, registerContextNotificationClick } from './handlers/context-menu';
import {
  bootstrapInstalledDefaults,
  ensureTrustedStorageAccessLevel,
  onExtensionReady,
} from './handlers/lifecycle';
import { registerMessageHandlers } from './handlers/messages';
import { registerPortHandlers } from './handlers/ports';
import { registerVulnEvents } from './handlers/vulns';

// Extension açıldığında veya güncellendiğinde tüm background bileşenlerini sırayla hazırlar.
export async function initBackground(): Promise<void> {
  ensurePluginsRegistered();
  void ensureTrustedStorageAccessLevel().catch((err) => logBackgroundError('storage:accessLevel', err));
  void reclaimOrphanScanIntent().catch((err) => logBackgroundError('scan:reclaimIntent', err));
  registerQueueNotifyHandler(maybeNotifyIntegrationQueued);

  registerMessageHandlers();
  registerPortHandlers();
  registerContextMenuHandler();
  registerContextNotificationClick();
  registerFeedAlarms();
  registerVulnEvents();
  registerContentSettingsBroadcast();
  registerScanCacheInvalidation();
  registerContentScanRateLimitCleanup();

  initSettingsUiMode();
  initAnalytics();

  chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install') {
      void bootstrapInstalledDefaults().catch((err) =>
        logBackgroundError('lifecycle:bootstrapInstalledDefaults', err),
      );
    }
  });

  await onExtensionReady();
}
