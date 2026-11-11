// runtime.onMessage üzerinden gelen tüm isteklerin merkezi kayıt noktası.

import { getTotalQueueDepth, scanQueueDepth } from '@/services/rate-limiter';
import { getContentSettings, storageSet } from '@/services/storage';
import { CONTENT_PANEL_SCALE_KEY } from '@/shared/storage-keys';

import { registerFeedMessageHandlers } from './feed-message-handlers';
import { registerHistoryMessageHandlers } from './history-message-handlers';
import { registerMessageHandler } from './message-handler-registry';
import { registerScanMessageHandlers } from './scan-message-handlers';

export function registerMessageHandlers(): void {
  registerMessageHandler('GET_CONTENT_SETTINGS', async () => {
    const settings = await getContentSettings();
    return { ok: true, settings };
  });

  registerMessageHandler('GET_QUEUE', async () => ({
    pending: scanQueueDepth() + getTotalQueueDepth(),
  }));

  registerMessageHandler('SET_CONTENT_PANEL_SCALE', async (data) => {
    await storageSet({ [CONTENT_PANEL_SCALE_KEY]: data.scale });
    return { ok: true };
  });

  registerFeedMessageHandlers(registerMessageHandler);
  registerHistoryMessageHandlers(registerMessageHandler);
  registerScanMessageHandlers(registerMessageHandler);
}
