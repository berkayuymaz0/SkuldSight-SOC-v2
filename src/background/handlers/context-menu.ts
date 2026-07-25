// Sağ tık menüsü üzerinden IoC taraması.
// Seçili metni tarayıp sonucu depolar ve kullanıcıyı bilgilendirir.

import { t } from '@/i18n';
import {
  APP_NAME,
  ensureUiLangHydrated,
  persistContextScanResult,
  notifyContextMenuScanOutcome,
} from '@/services/settings/uimode';
import { logBackgroundError } from '@/shared/log-background-error';

import {
  ContextFull,
  handleScanInputStreaming,
  policyToOptions,
  scanErrorResult,
} from '@/services/scan';

// Depolanan arayüz dilini okuyup menü başlığını o dilde döndürür.
async function resolveContextMenuTitle(): Promise<string> {
  await ensureUiLangHydrated();
  return t('contextMenuScanSelection', { app: APP_NAME });
}

// Extension menüsünde "Scan selection" öğesini oluşturur veya günceller.
export function ensureContextMenu(): void {
  void resolveContextMenuTitle()
    .then((title) => {
      chrome.contextMenus.removeAll(() => {
        chrome.contextMenus.create({
          id: 'vt-check-ioc',
          title,
          contexts: ['selection'],
        });
      });
    })
    .catch((err) => logBackgroundError('context-menu:ensure', err));
}

// Options'ta dil değişirse menü başlığını günceller (chrome.contextMenus çalışırken yeniden oluşturulabilir).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.vtUiLang) {
    ensureContextMenu();
  }
});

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
