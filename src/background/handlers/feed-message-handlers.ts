// Feed mesaj handler kayıtları (haber + scan USOM enrichment için address search yok).

import type { GetReturnType } from '@webext-core/messaging';

import { toNewsFeedResponse } from '@/core/schemas/feeds';
import type { ProtocolMap } from '@/messaging/protocol';
import {
  getNewsPayload,
  refreshNewsWithOptionalNotification,
} from '@/services/feeds';

import type { MessageHandlerRegistrar } from './message-handler-registry';

export function registerFeedMessageHandlers(register: MessageHandlerRegistrar): void {
  register('GET_NEWS', async () => {
    const payload = await getNewsPayload(false);
    return toNewsFeedResponse(payload) as GetReturnType<ProtocolMap['GET_NEWS']>;
  });

  register('REFRESH_NEWS', async (data) => {
    const payload = await refreshNewsWithOptionalNotification(data?.autoRefresh === true);
    return toNewsFeedResponse(payload) as GetReturnType<ProtocolMap['REFRESH_NEWS']>;
  });
}
