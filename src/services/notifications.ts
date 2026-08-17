// chrome.notifications API ile kullanıcıya tarama, haber ve kuyruk uyarıları gösterir.

import { logBackgroundError } from '@/shared/log-background-error';

export const APP_NAME = 'SkuldSight SOC';
export const NOTIFY_MESSAGE_MAX = 250;

export type NotificationKind = 'queue' | 'news' | 'context';

// Aynı türdeki bildirimlerin üst üste binmemesi için benzersiz kimlik üretir.
function uniqueNotificationId(kind: NotificationKind): string {
  return `skuldsight-${kind}-${String(Date.now())}`;
}

// chrome.notifications.create ile kısa başlık ve mesajlı sistem bildirimi gösterir.
export function showNotification(kind: NotificationKind, title: string, message: string): void {
  try {
    let msg = String(message || '');
    if (msg.length > NOTIFY_MESSAGE_MAX) {
      msg = `${msg.slice(0, NOTIFY_MESSAGE_MAX - 3)}...`;
    }
    const created = chrome.notifications.create(uniqueNotificationId(kind), {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon48.png'),
      title: String(title || APP_NAME),
      message: msg,
    });
    if (created && typeof (created as Promise<string>).then === 'function') {
      void (created as Promise<string>).catch((err) =>
        logBackgroundError('notifications:create', err),
      );
    }
  } catch (err) {
    logBackgroundError('notifications:create', err);
  }
}
