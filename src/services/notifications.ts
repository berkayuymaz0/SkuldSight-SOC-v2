// chrome.notifications API ile kullanıcıya tarama, haber ve kuyruk uyarıları gösterir.

import { logBackgroundError } from '@/shared/log-background-error';

export const APP_NAME = 'SkuldSight SOC';
export const NOTIFY_MESSAGE_MAX = 250;

export type NotificationKind = 'queue' | 'news' | 'context' | 'vuln';

const CONTEXT_ID_PREFIX = 'skuldsight-context-';

/** The window id is kept in the notification id: it survives a worker restart. */
export function contextNotificationId(windowId?: number): string {
  return `${CONTEXT_ID_PREFIX}${String(windowId ?? 0)}-${String(Date.now())}`;
}

/** Window of a context-scan notification (0 = unknown), or null for other kinds. */
export function contextNotificationWindowId(id: string): number | null {
  if (!id.startsWith(CONTEXT_ID_PREFIX)) {
    return null;
  }
  return Number.parseInt(id.slice(CONTEXT_ID_PREFIX.length), 10) || 0;
}

const NEWS_ID_PREFIX = 'skuldsight-news-';

/** Holds the window in use, where a click opens the news. */
export async function newsNotificationId(): Promise<string> {
  const windowId = await chrome.windows.getLastFocused().then(({ id }) => id, () => undefined);
  return `${NEWS_ID_PREFIX}${String(windowId ?? 0)}-${String(Date.now())}`;
}

/** Window of a news notification (0 = unknown), or null for other kinds. */
export function newsNotificationWindowId(id: string): number | null {
  return id.startsWith(NEWS_ID_PREFIX) ? Number.parseInt(id.slice(NEWS_ID_PREFIX.length), 10) || 0 : null;
}

const VULN_ID_PREFIX = 'skuldsight-vuln-';
const VULN_ID = /^skuldsight-vuln-(\d+)-(CVE-\d{4}-\d+)?-\d+$/;

/** Window and CVE of a Heimdal notification ('' = several CVEs), or null for other kinds. */
export function parseVulnNotificationId(id: string): { windowId: number; cve: string } | null {
  const match = VULN_ID.exec(id);
  return match ? { windowId: Number(match[1]), cve: match[2] ?? '' } : null;
}

/** `keep`: stays on screen until it is dismissed. */
export async function showVulnNotification(
  title: string, message: string, options: { cve?: string; keep?: boolean; at?: number } = {},
): Promise<void> {
  const windowId = await chrome.windows.getLastFocused().then(({ id }) => id, () => undefined);
  showNotification('vuln', title, message, {
    replaceId: `${VULN_ID_PREFIX}${String(windowId ?? 0)}-${options.cve ?? ''}-${String(Date.now())}`,
    requireInteraction: options.keep === true,
    ...(options.at ? { eventTime: options.at } : {}),
  });
}

// Aynı türdeki bildirimlerin üst üste binmemesi için benzersiz kimlik üretir.
function uniqueNotificationId(kind: NotificationKind): string {
  return `skuldsight-${kind}-${String(Date.now())}`;
}

// chrome.notifications.create ile kısa başlık ve mesajlı sistem bildirimi gösterir.
export function showNotification(
  kind: NotificationKind,
  title: string,
  message: string,
  options: { replaceId?: string; requireInteraction?: boolean; eventTime?: number } = {},
): void {
  try {
    let msg = String(message || '');
    if (msg.length > NOTIFY_MESSAGE_MAX) {
      msg = `${msg.slice(0, NOTIFY_MESSAGE_MAX - 3)}...`;
    }
    const created = chrome.notifications.create(options.replaceId ?? uniqueNotificationId(kind), {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon48.png'),
      title: String(title || APP_NAME),
      message: msg,
      ...(options.requireInteraction === undefined ? {} : { requireInteraction: options.requireInteraction }),
      ...(options.eventTime ? { eventTime: options.eventTime } : {}),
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
