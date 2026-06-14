// Background mesajlaşma ve service worker uyandırma.

import { resolveErrorMessage } from '@/i18n';
import type { BackgroundMessageType } from '@/messaging';
import { sendMessage } from '@/messaging';

// Hata nesnelerini popup bileşenlerinin kullanabileceği okunur metne çevirir.
export { resolveErrorMessage };

// Chrome extension mesajlaşmasındaki geçici bağlantı hatalarını ayırt eder.
function isTransientMessagingError(err: unknown): boolean {
  const em = String(err instanceof Error ? err.message : err).toLowerCase();
  return em.includes('receiving end') || em.includes('could not establish connection');
}

// Background service worker'a mesaj gönderir; geçici hatalarda bir kez yeniden dener.
export async function sendToBackground<T>(
  type: BackgroundMessageType,
  data?: unknown,
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return (await sendMessage(type, data as never)) as T;
    } catch (err) {
      if (attempt < 1 && isTransientMessagingError(err)) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        continue;
      }
      throw err;
    }
  }
  throw new Error('send_failed');
}

// Uyuyan service worker'ı GET_QUEUE mesajıyla uyandırır.
export async function wakeServiceWorkerThen(): Promise<Error | undefined> {
  try {
    await sendToBackground('GET_QUEUE');
    return undefined;
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}
