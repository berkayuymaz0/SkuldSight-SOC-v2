// Rate limiter ve entegrasyon kuyruklarından gelen bildirimleri kullanıcıya ileten köprü modülü.

import { t } from '@/i18n';
import { ensureUiLangHydrated, isNotifyQueuedEnabled } from '@/services/settings/uimode';
import { APP_NAME, showNotification } from '@/services/notifications';
import { logBackgroundError } from '@/shared/log-background-error';
import type { IntegrationId } from '@/services/rate-limiter';

export { APP_NAME, showNotification } from '@/services/notifications';
export type { NotificationKind } from '@/services/notifications';

// VT oran sınırına takılan istekler için kullanıcıya kuyruk bildirimi gösterir.
export function notifyQueued(): void {
  if (!isNotifyQueuedEnabled()) {
    return;
  }
  void ensureUiLangHydrated()
    .then(() => {
      showNotification('queue', APP_NAME, t('notifyQueuedMessage'));
    })
    .catch((err) => logBackgroundError('notifications:queueHydrate', err));
}

// Yalnızca VT kuyruğunda bekleyen iş varsa kuyruk toast'ını tetikler.
export function maybeNotifyIntegrationQueued(id: IntegrationId, waitingCount: number): void {
  if (id !== 'vt' || waitingCount <= 0) {
    return;
  }
  notifyQueued();
}
