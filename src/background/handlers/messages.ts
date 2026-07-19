// runtime.onMessage üzerinden gelen tüm isteklerin merkezi kayıt noktası.

import { getTotalQueueDepth, scanQueueDepth } from '@/services/rate-limiter';
import { getContentSettings } from '@/services/storage';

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

  registerFeedMessageHandlers(registerMessageHandler);
  registerHistoryMessageHandlers(registerMessageHandler);
  registerScanMessageHandlers(registerMessageHandler);
}
