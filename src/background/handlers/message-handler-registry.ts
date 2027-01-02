// Background mesaj handler kaydı — sender guard ve payload parse.

import type { GetDataType, GetReturnType } from '@webext-core/messaging';
import type { Runtime } from 'webextension-polyfill';

import {
  onMessage,
  parseMessagePayload,
  type BackgroundMessageType,
  type ProtocolMap,
} from '@/messaging/protocol';
import {
  isMessageAllowedForSender,
  isTrustedRuntimeSender,
} from '@/messaging/sender-guards';

function unauthorized(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function guardMessageSender<T extends BackgroundMessageType>(
  type: T,
  sender: Runtime.MessageSender | undefined,
): boolean {
  if (!isTrustedRuntimeSender(sender)) {
    return false;
  }
  return isMessageAllowedForSender(type, sender);
}

export type MessageHandlerRegistrar = typeof registerMessageHandler;

export function registerMessageHandler<T extends BackgroundMessageType>(
  type: T,
  handler: (
    data: GetDataType<ProtocolMap[T]>,
    sender: Runtime.MessageSender,
  ) => Promise<GetReturnType<ProtocolMap[T]>>,
): void {
  onMessage(type, async (message) => {
    if (!guardMessageSender(type, message.sender)) {
      if (!isTrustedRuntimeSender(message.sender)) {
        return unauthorized('unauthorized_sender') as GetReturnType<ProtocolMap[T]>;
      }
      return unauthorized('unauthorized_message') as GetReturnType<ProtocolMap[T]>;
    }
    try {
      const data = parseMessagePayload(type, message.data);
      // Awaited so a ZodError thrown asynchronously inside the handler is mapped too.
      return await handler(data as GetDataType<ProtocolMap[T]>, message.sender as Runtime.MessageSender);
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === 'ZodError' || err.constructor?.name === 'ZodError')
      ) {
        return unauthorized('invalid_payload') as GetReturnType<ProtocolMap[T]>;
      }
      throw err;
    }
  });
}
