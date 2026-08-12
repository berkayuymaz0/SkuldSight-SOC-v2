// Options — Data sekmesi: yerel geçmiş sayaçları.

import { sendMessage } from '@/messaging/protocol';

import { t } from './settings/shared';

function countEntries(payload: { entries?: unknown[] } | undefined): number {
  return Array.isArray(payload?.entries) ? payload.entries.length : 0;
}

/** Recent / batch geçmiş kayıt sayılarını Data sekmesinde günceller. */
export async function refreshDataPanelCounts(): Promise<void> {
  const recentEl = document.getElementById('data-recent-count');
  const batchEl = document.getElementById('data-batch-count');
  if (!recentEl && !batchEl) {
    return;
  }

  try {
    const [recent, batch] = await Promise.all([
      sendMessage('GET_RECENT_HISTORY'),
      sendMessage('GET_BATCH_HISTORY'),
    ]);
    if (recentEl) {
      recentEl.textContent = t('optDataRecentCount', { n: countEntries(recent) });
    }
    if (batchEl) {
      batchEl.textContent = t('optDataBatchCount', { n: countEntries(batch) });
    }
  } catch {
    if (recentEl) {
      recentEl.textContent = '—';
    }
    if (batchEl) {
      batchEl.textContent = '—';
    }
  }
}

/** Data panel sayaçlarını mount sırasında yükler. */
export function bindDataPanel(): void {
  void refreshDataPanelCounts();
}
