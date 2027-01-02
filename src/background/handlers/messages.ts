// runtime.onMessage üzerinden gelen tüm isteklerin merkezi kayıt noktası.

import { waitingScanCount } from '@/services/rate-limiter';
import { getContentSettings, storageSet } from '@/services/storage';
import { siteRuleFor, withSiteExcluded } from '@/shared/page-ioc';
import { CONTENT_PANEL_SCALE_KEY } from '@/shared/storage-keys';

import { registerAnnotationMessageHandlers } from './annotation-message-handlers';
import { registerFeedMessageHandlers } from './feed-message-handlers';
import { registerHistoryMessageHandlers } from './history-message-handlers';
import { registerMessageHandler } from './message-handler-registry';
import { registerScanMessageHandlers } from './scan-message-handlers';
import { registerVulnMessageHandlers } from './vulns';

export function registerMessageHandlers(): void {
  registerMessageHandler('GET_CONTENT_SETTINGS', async () => {
    const settings = await getContentSettings();
    return { ok: true, settings };
  });

  registerMessageHandler('GET_QUEUE', async () => ({
    pending: waitingScanCount(),
  }));

  registerMessageHandler('SET_CONTENT_PANEL_SCALE', async (data) => {
    await storageSet({ [CONTENT_PANEL_SCALE_KEY]: data.scale });
    return { ok: true };
  });

  registerMessageHandler('EXCLUDE_THIS_SITE', async (_data, sender) => {
    const host = siteRuleFor(String(sender.url ?? ''));
    const settings = await getContentSettings();
    // On an allowlist the site was named on purpose; that is changed in the settings.
    if (!host || settings.vtContentIocListMode === 'whitelist') {
      return { ok: false };
    }
    const next = withSiteExcluded(settings.vtDomainBadgeBlacklist, host, true);
    await storageSet({ vtDomainBadgeBlacklist: next });
    return { ok: true };
  });

  registerAnnotationMessageHandlers(registerMessageHandler);
  registerFeedMessageHandlers(registerMessageHandler);
  registerHistoryMessageHandlers(registerMessageHandler);
  registerScanMessageHandlers(registerMessageHandler);
  registerVulnMessageHandlers(registerMessageHandler);
}
