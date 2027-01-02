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
import { contextNotificationWindowId, newsNotificationWindowId, parseVulnNotificationId } from '@/services/notifications';
import { storageGet, storageSet } from '@/services/storage';
import { normalizeIocInput } from '@/shared/core';
import { logBackgroundError } from '@/shared/log-background-error';
import { OPEN_NEWS_KEY, OPEN_VULN_KEY, STORAGE_KEYS } from '@/shared/storage-keys';
import { findCves } from '@/shared/vulns';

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
  | { kind: 'cve'; cve: string }
  | { kind: 'multiple' };

/**
 * Picks what to scan from a page selection. An exact IOC is used as is; otherwise
 * the surrounding text is ignored when it holds exactly one distinct IOC, or no IOC and one CVE.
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
  const cves = only ? [] : findCves(text);
  if (cves.length > 1) {
    return { kind: 'multiple' };
  }
  if (cves[0]) {
    return { kind: 'cve', cve: cves[0] };
  }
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

// Menü tıklamasında seçili metni context kaynağıyla tarar (streaming core; kısmi sonuçlar paylaşılan kayda yazılır).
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
    if (selection.kind === 'cve') {
      openVuln(selection.cve, info.menuItemId === MENU_ID_PANEL ? null : (tab?.windowId ?? 0));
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

/**
 * Opens the popup or side panel on one of its tabs. The tab is set first but not awaited:
 * waiting would cost the click its user gesture. `signal` reaches a panel that is open already.
 * `windowId` null: the panel has been opened by the caller.
 */
function openTab(tab: 'news' | 'vulns', signal: Record<string, unknown>, windowId: number | null): void {
  void storageSet({ [STORAGE_KEYS.popupActiveTab]: tab }).catch((err) => logBackgroundError(`${tab}:openTab`, err));
  void chrome.storage.session?.set(signal).catch((err) => logBackgroundError(`${tab}:openTab`, err));
  if (windowId === null) {
    return;
  }
  void openSkuldSightUi({ tab: windowId ? { windowId } : null }).then(async ({ ok }) => {
    if (!ok) await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
  }).catch((err) => logBackgroundError(`${tab}:open`, err));
}

function openNews(windowId: number): void {
  openTab('news', { [OPEN_NEWS_KEY]: Date.now() }, windowId);
}

/** Without a CVE the inbox opens. */
export function openVuln(cve: string, windowId: number | null): void {
  openTab('vulns', { [OPEN_VULN_KEY]: { cve, ts: Date.now() } }, windowId);
}

// Sağ tık taraması ve haber bildirimine tıklanınca sonucu popup/yan panelde açar.
export function registerContextNotificationClick(): void {
  chrome.notifications.onClicked.addListener((id) => {
    const newsWindowId = newsNotificationWindowId(id);
    const vuln = parseVulnNotificationId(id);
    if (newsWindowId !== null || vuln) {
      if (vuln) {
        openVuln(vuln.cve, vuln.windowId);
      } else if (newsWindowId !== null) {
        openNews(newsWindowId);
      }
      void Promise.resolve(chrome.notifications.clear(id)).catch((err) =>
        logBackgroundError('context-menu:notificationClear', err),
      );
      return;
    }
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
