// Rate limiter ve entegrasyon kuyruklarından gelen bildirimleri kullanıcıya ileten köprü modülü.

import { t } from '@/i18n';
import { ensureUiLangHydrated, isNotifyQueuedEnabled } from '@/services/settings/uimode';
import { APP_NAME, showNotification } from '@/services/notifications';
import { logBackgroundError } from '@/shared/log-background-error';
import { interactiveThrottlePriority, type IntegrationId } from '@/services/rate-limiter';

/** One OS notification slot for the queue toast: a new one replaces the old. */
const QUEUE_NOTIFICATION_ID = 'skuldsight-queue';
/** A batch of N lookups used to raise ~N toasts; at most one per minute now. */
export const QUEUE_NOTIFY_COOLDOWN_MS = 60_000;
let lastQueueNotifyAt = Number.NEGATIVE_INFINITY;

/** Test helper — forget the last queue toast time. */
export function resetQueueNotifyCooldownForTests(): void {
  lastQueueNotifyAt = Number.NEGATIVE_INFINITY;
}

export { APP_NAME, showNotification } from '@/services/notifications';
export type { NotificationKind } from '@/services/notifications';

// VT oran sınırına takılan istekler için kullanıcıya kuyruk bildirimi gösterir.
export function notifyQueued(): void {
  if (!isNotifyQueuedEnabled()) {
    return;
  }
  const now = Date.now();
  if (now - lastQueueNotifyAt < QUEUE_NOTIFY_COOLDOWN_MS) {
    return;
  }
  lastQueueNotifyAt = now;
  void ensureUiLangHydrated()
    .then(() => {
      // The preference may only be known after hydration on a cold worker.
      if (!isNotifyQueuedEnabled()) {
        return;
      }
      showNotification('queue', APP_NAME, t('notifyQueuedMessage'), {
        replaceId: QUEUE_NOTIFICATION_ID,
      });
    })
    .catch((err) => logBackgroundError('notifications:queueHydrate', err));
}

// Yalnızca etkileşimli bir VT isteği kuyrukta beklerse toast gösterir (batch'in kendi ilerlemesi var).
export function maybeNotifyIntegrationQueued(
  id: IntegrationId,
  waitingCount: number,
  priority = 0,
): void {
  if (id !== 'vt' || waitingCount <= 0 || priority < interactiveThrottlePriority()) {
    return;
  }
  notifyQueued();
}
