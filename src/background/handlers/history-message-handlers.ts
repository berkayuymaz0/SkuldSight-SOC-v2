// Geçmiş ve batch özet mesaj handler kayıtları.

import type { MessageHandlerRegistrar } from './message-handler-registry';
import { historyResponseSchema, type HistoryResponse } from '@/messaging/protocol';
import { appendBatchHistoryAndRecent, enqueueLocalDataWrite } from '@/services/analytics';
import { clearScanEventLogInChain } from '@/services/scan-events';
import {
  BATCH_HISTORY_KEY,
  RECENT_HISTORY_KEY,
  storageGet,
  storageRemove,
  storageSet,
} from '@/services/storage';
import { logBackgroundError } from '@/shared/log-background-error';
import { STORAGE_KEYS } from '@/shared/storage-keys';

function toHistoryResponse(list: unknown[]): HistoryResponse {
  const parsed = historyResponseSchema.safeParse({ entries: list });
  if (parsed.success) {
    return parsed.data;
  }
  // Drop corrupt rows; keep wire contract even when storage is partially stale.
  const entries = list.filter((row) => {
    if (!row || typeof row !== 'object') {
      return false;
    }
    return typeof (row as { ts?: unknown }).ts === 'number';
  });
  const retry = historyResponseSchema.safeParse({ entries });
  return retry.success ? retry.data : { entries: [] };
}

export function registerHistoryMessageHandlers(register: MessageHandlerRegistrar): void {
  register('GET_RECENT_HISTORY', async () => {
    const data = await storageGet([RECENT_HISTORY_KEY]);
    const list = Array.isArray(data[RECENT_HISTORY_KEY]) ? data[RECENT_HISTORY_KEY] : [];
    return toHistoryResponse(list);
  });

  register('GET_BATCH_HISTORY', async () => {
    const data = await storageGet([BATCH_HISTORY_KEY]);
    const list = Array.isArray(data[BATCH_HISTORY_KEY]) ? data[BATCH_HISTORY_KEY] : [];
    return toHistoryResponse(list);
  });

  register('SAVE_BATCH_HISTORY', async (data) => {
    try {
      await appendBatchHistoryAndRecent(data.summary);
    } catch (err) {
      // e.g. storage.local QUOTA_BYTES exceeded (no per-item limit in local) — surface for diagnosis.
      logBackgroundError('history:saveBatchHistory', err);
      throw err;
    }
    return { ok: true };
  });

  register('CLEAR_HISTORY_SECTION', async (data) => {
    const section = data?.section === 'batch' ? 'batch' : 'general';
    await enqueueLocalDataWrite(async () => {
      if (section === 'batch') {
        const stored = await storageGet([RECENT_HISTORY_KEY]);
        const list = Array.isArray(stored[RECENT_HISTORY_KEY]) ? stored[RECENT_HISTORY_KEY] : [];
        const filtered = list.filter((entry: unknown) => {
          const row = entry as { type?: string };
          return !(row && row.type === 'batch-summary');
        });
        await storageSet({
          [BATCH_HISTORY_KEY]: [],
          [RECENT_HISTORY_KEY]: filtered,
        });
        await clearScanEventLogInChain((e) => e.source !== 'batch');
        return;
      }
      await storageSet({ [RECENT_HISTORY_KEY]: [] });
      // The dashboard's all-time counters describe the same scans.
      await storageRemove(STORAGE_KEYS.analytics);
      // The pinned last result (popup/side panel reopen) carries an IOC too.
      await storageRemove(STORAGE_KEYS.contextScanResult);
      await clearScanEventLogInChain();
    });
    return { ok: true };
  });
}
