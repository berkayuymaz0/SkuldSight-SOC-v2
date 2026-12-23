// Sağ tık menüsü üzerinden IoC taraması.
// Seçili metni tarayıp sonucu depolar ve kullanıcıyı bilgilendirir.

import { detectIoc } from '@/core/ioc/detect';
import { collectIocRanges } from '@/core/ioc/extract/collect-ranges';
import { t } from '@/i18n';
import {
  APP_NAME,
  ensureUiLangHydrated,
  notifyContextMenuScanOutcome,
  openContextScanPanel,
  openSkuldSightUi,
  persistContextScanResult,
  UI_MODE_KEY,
} from '@/services/settings/uimode';
import { contextNotificationWindowId } from '@/services/notifications';
import { storageGet } from '@/services/storage';
import { normalizeIocInput } from '@/shared/core';
import { logBackgroundError } from '@/shared/log-background-error';

import {
  ContextFull,
  handleScanInputStreaming,
  policyToOptions,
} from '@/services/scan';

const MENU_ID = 'vt-check-ioc';
/**
 * Same item while the side panel is the active UI. The mode travels in the id
 * because a cold worker cannot read storage before `sidePanel.open()` without
 * losing the user gesture.
 */
const MENU_ID_PANEL = 'vt-check-ioc-panel';

export type SelectionResolution =
  | { kind: 'scan'; input: string }
  | { kind: 'multiple' };

/**
 * Picks what to scan from a page selection. An exact IOC is used as is; otherwise
 * the surrounding text is ignored when it holds exactly one distinct IOC.
 */
export function resolveSelection(text: string): SelectionResolution {
  if (detectIoc(normalizeIocInput(text)).kind !== 'unknown') {
    return { kind: 'scan', input: text };
  }
  const found = new Set(collectIocRanges(text).map((range) => range.value));
  if (found.size > 1) {
    return { kind: 'multiple' };
  }
  const [only] = found;
  return { kind: 'scan', input: only ?? text };
}

async function createContextMenu(): Promise<void> {
  await ensureUiLangHydrated();
  const mode = (await storageGet([UI_MODE_KEY]))[UI_MODE_KEY];
  const title = t('contextMenuScanSelection', { app: APP_NAME });
  await new Promise<void>((resolve) => {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create(
        {
          id: mode === 'sidepanel' ? MENU_ID_PANEL : MENU_ID,
          title,
          contexts: ['selection'],
        },
        () => {
          const detail = chrome.runtime.lastError?.message;
          if (detail) {
            logBackgroundError('context-menu:create', new Error(detail));
          }
          resolve();
        },
      );
    });
  });
}

let menuQueue: Promise<void> = Promise.resolve();

// Extension menüsünde "Scan selection" öğesini oluşturur veya günceller.
// Sıralı: eşzamanlı iki removeAll/create çifti aynı id'yi iki kez oluşturabilir.
export function ensureContextMenu(): Promise<void> {
  menuQueue = menuQueue
    .then(createContextMenu)
    .catch((err) => logBackgroundError('context-menu:ensure', err));
  return menuQueue;
}

// Dil başlığı, UI modu ise öğe kimliğini belirler; ikisi de değişince menü yenilenir.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.vtUiLang || changes[UI_MODE_KEY])) {
    void ensureContextMenu();
  }
});

async function reportMultipleIocs(text: string): Promise<void> {
  const payload = {
    ok: false as const,
    error: 'Selection holds more than one IOC',
    errorKey: 'errorMultipleIocs',
  };
  await persistContextScanResult(payload, text);
  await notifyContextMenuScanOutcome(payload);
}

// Menü tıklamasında seçili metni context kaynağıyla tarar (streaming core; progress no-op).
export function registerContextMenuHandler(): void {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    const text = (info.selectionText || '').trim();
    if (!text) {
      return;
    }
    // Before any await: the panel only opens inside the click's user gesture.
    openContextScanPanel(info.menuItemId === MENU_ID_PANEL, tab?.windowId);
    const selection = resolveSelection(text);
    if (selection.kind === 'multiple') {
      void reportMultipleIocs(text).catch((err) =>
        logBackgroundError('context-menu:multiple', err),
      );
      return;
    }
    void handleScanInputStreaming(selection.input, 'context', {
      ...policyToOptions(ContextFull),
    }).catch((err) => {
      // Streaming side effects own failure persistence/notification and scan ordering.
      logBackgroundError('context-menu:scan', err);
    });
  });
}

// Sağ tık taraması bildirimine tıklanınca sonucu popup/yan panelde açar.
export function registerContextNotificationClick(): void {
  chrome.notifications.onClicked.addListener((id) => {
    const windowId = contextNotificationWindowId(id);
    if (windowId === null) {
      return;
    }
    void openSkuldSightUi({ tab: windowId ? { windowId } : null });
    void Promise.resolve(chrome.notifications.clear(id)).catch((err) =>
      logBackgroundError('context-menu:notificationClear', err),
    );
  });
}
