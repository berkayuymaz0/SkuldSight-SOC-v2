// Feed mesaj handler kayıtları (haber + scan USOM enrichment için address search yok).

import type { GetReturnType } from '@webext-core/messaging';

import { toNewsFeedResponse } from '@/core/schemas/feeds';
import type { ProtocolMap } from '@/messaging/protocol';
import {
  getNewsPayload,
  refreshNewsWithOptionalNotification,
} from '@/services/feeds';

import { logBackgroundError } from '@/shared/log-background-error';

import type { MessageHandlerRegistrar } from './message-handler-registry';

export function registerFeedMessageHandlers(register: MessageHandlerRegistrar): void {
  register('GET_NEWS', async () => {
    try {
      const payload = await getNewsPayload(false);
      return toNewsFeedResponse(payload) as GetReturnType<ProtocolMap['GET_NEWS']>;
    } catch (err) {
      logBackgroundError('feeds:GET_NEWS', err);
      throw err;
    }
  });

  register('REFRESH_NEWS', async (data) => {
    try {
      const payload = await refreshNewsWithOptionalNotification(data?.autoRefresh === true);
      return toNewsFeedResponse(payload) as GetReturnType<ProtocolMap['REFRESH_NEWS']>;
    } catch (err) {
      logBackgroundError('feeds:REFRESH_NEWS', err);
      throw err;
    }
  });
}
