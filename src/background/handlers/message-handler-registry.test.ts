// Mesaj handler kaydı: gönderen kapısı ve payload hatalarının eşlenmesi.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const listeners = new Map<string, (message: { data: unknown; sender: unknown }) => Promise<unknown>>();

vi.mock('@/messaging/protocol', () => ({
  onMessage: (type: string, fn: (message: { data: unknown; sender: unknown }) => Promise<unknown>) => {
    listeners.set(type, fn);
  },
  parseMessagePayload: (_type: string, data: unknown) => data,
}));

vi.mock('@/messaging/sender-guards', () => ({
  isTrustedRuntimeSender: (sender: { id?: string } | undefined) => sender?.id === 'self',
  isMessageAllowedForSender: () => true,
}));

import { registerMessageHandler } from './message-handler-registry';

describe('registerMessageHandler', () => {
  beforeEach(() => listeners.clear());

  it('maps a ZodError thrown asynchronously inside the handler to invalid_payload', async () => {
    registerMessageHandler('GET_QUEUE', async () => {
      await Promise.resolve();
      z.object({ n: z.number() }).parse({ n: 'x' });
      return { pending: 0 };
    });
    await expect(listeners.get('GET_QUEUE')!({ data: undefined, sender: { id: 'self' } }))
      .resolves.toEqual({ ok: false, error: 'invalid_payload' });
  });

  it('rejects senders from another extension before running the handler', async () => {
    const handler = vi.fn(async () => ({ pending: 0 }));
    registerMessageHandler('GET_QUEUE', handler);
    await expect(listeners.get('GET_QUEUE')!({ data: undefined, sender: { id: 'other' } }))
      .resolves.toEqual({ ok: false, error: 'unauthorized_sender' });
    expect(handler).not.toHaveBeenCalled();
  });
});
