// Kuyruk derinliği bildirimi için background callback enjeksiyonu (import cycle kırma).

import type { IntegrationId } from './types';

/** `priority`: the waiting request's throttle priority (interactive > batch). */
export type QueueNotifyFn = (id: IntegrationId, waitingCount: number, priority: number) => void;

let queueNotifyHandler: QueueNotifyFn | null = null;

// Background modülünün kuyruk bildirimi callback'ini kaydeder.
export function registerQueueNotifyHandler(fn: QueueNotifyFn): void {
  queueNotifyHandler = fn;
}

// Test ortamında kayıtlı bildirim handler'ını temizler.
export function resetQueueNotifyHandlerForTests(): void {
  queueNotifyHandler = null;
}

// Kuyrukta bekleyen iş varsa kayıtlı handler'a bildirim gönderir.
export function maybeNotifyQueueDepth(id: IntegrationId, waitingCount: number, priority = 0): void {
  if (waitingCount <= 0 || !queueNotifyHandler) {
    return;
  }
  queueNotifyHandler(id, waitingCount, priority);
}
