// Options — Data sekmesi: yerel geçmiş sayaçları + scan cache clear.

import { pluralKey } from '@/i18n';
import { sendMessage } from '@/messaging/protocol';

import { showToast, t } from './settings/shared';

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
      recentEl.textContent = t(pluralKey('optDataRecentCount', countEntries(recent)), { n: countEntries(recent) });
    }
    if (batchEl) {
      batchEl.textContent = t(pluralKey('optDataBatchCount', countEntries(batch)), { n: countEntries(batch) });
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

/** Data panel sayaçlarını mount sırasında yükler + cache clear. */
export function bindDataPanel(): void {
  void refreshDataPanelCounts();
  document.getElementById('btn-clear-scan-cache')?.addEventListener('click', () => {
    void (async () => {
      try {
        await sendMessage('CLEAR_SCAN_CACHE');
        showToast(t('toastScanCacheCleared'), 'success');
      } catch {
        showToast(t('toastErrGeneric'), 'error');
      }
    })();
  });
}
