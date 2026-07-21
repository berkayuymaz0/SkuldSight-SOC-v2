// Sağ tık menüsü üzerinden IoC taraması.
// Seçili metni tarayıp sonucu depolar ve kullanıcıyı bilgilendirir.

import { APP_NAME, persistContextScanResult, notifyContextMenuScanOutcome } from '@/services/settings/uimode';
import { logBackgroundError } from '@/shared/log-background-error';

import {
  ContextFull,
  handleScanInputStreaming,
  policyToOptions,
  scanErrorResult,
} from '@/services/scan';

// Extension menüsünde "Scan selection" öğesini oluşturur veya günceller.
export function ensureContextMenu(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'vt-check-ioc',
      title: `Scan selection with ${APP_NAME}`,
      contexts: ['selection'],
    });
  });
}

// Menü tıklamasında seçili metni context kaynağıyla tarar (streaming core; progress no-op).
export function registerContextMenuHandler(): void {
  chrome.contextMenus.onClicked.addListener((info) => {
    const text = (info.selectionText || '').trim();
    if (!text) {
      return;
    }
    void handleScanInputStreaming(text, 'context', {
      ...policyToOptions(ContextFull),
    }).catch((err) => {
      logBackgroundError('context-menu:scan', err);
      const errPayload = scanErrorResult(err);
      void persistContextScanResult(errPayload, text)
        .then(() => notifyContextMenuScanOutcome(errPayload))
        .catch((persistErr) => logBackgroundError('context-menu:persist', persistErr));
    });
  });
}
