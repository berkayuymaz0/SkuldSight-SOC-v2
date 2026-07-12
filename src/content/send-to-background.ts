// Content script için hafif background mesajlaşma — Zod/protocol barrel'ı içermez.

import { deserializeError } from '@aklinker1/zero-serialize-error';

export const CONTENT_SETTINGS_UPDATED = 'CONTENT_SETTINGS_UPDATED' as const;
export const SCAN_CACHE_CLEARED = 'SCAN_CACHE_CLEARED' as const;

let idSeq = Math.floor(Math.random() * 10_000);

function nextMessageId(): number {
  idSeq += 1;
  return idSeq;
}

/** webext-core messaging ile uyumlu mesaj gövdesi gönderir. */
export async function sendToBackground<T>(type: string, data?: unknown): Promise<T> {
  const message = {
    id: nextMessageId(),
    type,
    data,
    timestamp: Date.now(),
  };
  const response = (await chrome.runtime.sendMessage(message)) as { res?: T; err?: unknown } | undefined;
  if (response?.err != null) {
    throw deserializeError(response.err);
  }
  return response?.res as T;
}
