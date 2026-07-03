// Feed mesaj handler kayıtları (haber + USOM).

import type { GetReturnType } from '@webext-core/messaging';

import type { ProtocolMap } from '@/messaging/protocol';
import {
  fetchUsomDetail,
  getNewsPayload,
  getUsomPayload,
  refreshNewsWithOptionalNotification,
  refreshUsomWithOptionalNotification,
  searchUsomAddresses,
  type UsomDetailQuery,
} from '@/services/feeds';

import type { MessageHandlerRegistrar } from './message-handler-registry';

export function registerFeedMessageHandlers(register: MessageHandlerRegistrar): void {
  register('GET_NEWS', async () => {
    const payload = await getNewsPayload(false);
    return payload as GetReturnType<ProtocolMap['GET_NEWS']>;
  });

  register('REFRESH_NEWS', async (data) => {
    const payload = await refreshNewsWithOptionalNotification(data?.autoRefresh === true);
    return payload as GetReturnType<ProtocolMap['REFRESH_NEWS']>;
  });

  register('GET_USOM', async () => {
    const payload = await getUsomPayload(false);
    return payload as unknown as GetReturnType<ProtocolMap['GET_USOM']>;
  });

  register('REFRESH_USOM', async (data) => {
    const payload = await refreshUsomWithOptionalNotification(data?.autoRefresh === true);
    return payload as unknown as GetReturnType<ProtocolMap['REFRESH_USOM']>;
  });

  register('GET_USOM_DETAIL', async (data) => {
    const payload = await fetchUsomDetail(data as UsomDetailQuery);
    return payload as GetReturnType<ProtocolMap['GET_USOM_DETAIL']>;
  });

  register('SEARCH_USOM_ADDRESSES', async (data) => {
    const payload = await searchUsomAddresses(data ?? {});
    return payload as GetReturnType<ProtocolMap['SEARCH_USOM_ADDRESSES']>;
  });
}
