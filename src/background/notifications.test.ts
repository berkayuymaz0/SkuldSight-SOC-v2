// Kuyruk bildirimi: yalnız etkileşimli VT istekleri, tek bildirim yuvası, 60 sn bekleme.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const showNotification = vi.fn();

vi.mock('@/services/notifications', () => ({
  APP_NAME: 'SkuldSight SOC',
  showNotification: (...args: unknown[]) => showNotification(...args),
}));

vi.mock('@/services/settings/uimode', () => ({
  ensureUiLangHydrated: async () => undefined,
  isNotifyQueuedEnabled: () => true,
}));

import { batchThrottlePriority, interactiveThrottlePriority } from '@/services/rate-limiter';
import {
  maybeNotifyIntegrationQueued,
  QUEUE_NOTIFY_COOLDOWN_MS,
  resetQueueNotifyCooldownForTests,
} from './notifications';

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

describe('maybeNotifyIntegrationQueued', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    showNotification.mockClear();
    resetQueueNotifyCooldownForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stays silent for batch requests and other providers', async () => {
    maybeNotifyIntegrationQueued('vt', 5, batchThrottlePriority());
    maybeNotifyIntegrationQueued('otx', 5, interactiveThrottlePriority());
    await flush();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('shows one replaceable toast per cooldown window for interactive VT waits', async () => {
    for (let i = 0; i < 10; i++) {
      maybeNotifyIntegrationQueued('vt', 2, interactiveThrottlePriority());
    }
    await flush();
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification.mock.calls[0]![3]).toEqual({ replaceId: 'skuldsight-queue' });

    await vi.advanceTimersByTimeAsync(QUEUE_NOTIFY_COOLDOWN_MS);
    maybeNotifyIntegrationQueued('vt', 2, interactiveThrottlePriority());
    await flush();
    expect(showNotification).toHaveBeenCalledTimes(2);
  });
});
