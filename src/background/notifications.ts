// Rate limiter ve entegrasyon kuyruklarından gelen bildirimleri kullanıcıya ileten köprü modülü.

import { isNotifyQueuedEnabled } from '@/services/settings-uimode';
import { APP_NAME, showNotification } from '@/services/notifications';
import type { IntegrationId } from '@/services/rate-limiter';

export { APP_NAME, showNotification } from '@/services/notifications';

// VT oran sınırına takılan istekler için kullanıcıya kuyruk bildirimi gösterir.
export function notifyQueued(): void {
  if (!isNotifyQueuedEnabled()) {
    return;
  }
  showNotification('queue', APP_NAME, 'Request queued. Waiting for VT rate limit...');
}

// Yalnızca VT kuyruğunda bekleyen iş varsa kuyruk toast'ını tetikler.
export function maybeNotifyIntegrationQueued(id: IntegrationId, waitingCount: number): void {
  if (id !== 'vt' || waitingCount <= 0) {
    return;
  }
  notifyQueued();
}
