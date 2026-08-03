// Geçmiş ve batch özet mesaj handler kayıtları.

import type { MessageHandlerRegistrar } from './message-handler-registry';
import { appendBatchHistoryAndRecent, enqueueLocalDataWrite } from '@/services/analytics';
import { BATCH_HISTORY_KEY, RECENT_HISTORY_KEY, storageGet, storageSet } from '@/services/storage';
import { logBackgroundError } from '@/shared/log-background-error';
import { normalizeScanEvents } from '@/shared/scan-events';
import { STORAGE_KEYS } from '@/shared/storage-keys';

export function registerHistoryMessageHandlers(register: MessageHandlerRegistrar): void {
  register('GET_RECENT_HISTORY', async () => {
    const data = await storageGet([RECENT_HISTORY_KEY]);
    const list = Array.isArray(data[RECENT_HISTORY_KEY]) ? data[RECENT_HISTORY_KEY] : [];
    return { entries: list };
  });

  register('GET_BATCH_HISTORY', async () => {
    const data = await storageGet([BATCH_HISTORY_KEY]);
    const list = Array.isArray(data[BATCH_HISTORY_KEY]) ? data[BATCH_HISTORY_KEY] : [];
    return { entries: list };
  });

  register('SAVE_BATCH_HISTORY', async (data) => {
    try {
      await appendBatchHistoryAndRecent(data.summary);
    } catch (err) {
      // e.g. QUOTA_BYTES_PER_ITEM exceeded on a large batch CSV — surface for diagnosis.
      logBackgroundError('history:saveBatchHistory', err);
      throw err;
    }
    return { ok: true };
  });

  register('CLEAR_HISTORY_SECTION', async (data) => {
    const section = data?.section === 'batch' ? 'batch' : 'general';
    await enqueueLocalDataWrite(async () => {
      if (section === 'batch') {
        const stored = await storageGet([RECENT_HISTORY_KEY, STORAGE_KEYS.scanEvents]);
        const list = Array.isArray(stored[RECENT_HISTORY_KEY]) ? stored[RECENT_HISTORY_KEY] : [];
        const filtered = list.filter((entry: unknown) => {
          const row = entry as { type?: string };
          return !(row && row.type === 'batch-summary');
        });
        const events = normalizeScanEvents(stored[STORAGE_KEYS.scanEvents]).filter(
          (e) => e.source !== 'batch',
        );
        await storageSet({
          [BATCH_HISTORY_KEY]: [],
          [RECENT_HISTORY_KEY]: filtered,
          [STORAGE_KEYS.scanEvents]: events,
        });
        return;
      }
      await storageSet({
        [RECENT_HISTORY_KEY]: [],
        [STORAGE_KEYS.scanEvents]: [],
      });
    });
    return { ok: true };
  });
}
