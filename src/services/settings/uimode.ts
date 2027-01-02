// Popup/sidepanel geçişi, context scan persist ve bildirim tercihleri yönetimi.

import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import { refreshStoredPayload } from '@/shared/scan/refresh-stored-result';
import {
  applyStorageConfig,
  INTEGRATION_RATE_LIMITS_KEY,
} from '@/services/rate-limiter';
import { resolveErrorMessage, resolveUiLang, setLang, t } from '@/i18n';
import { APP_NAME, contextNotificationId, showNotification } from '@/services/notifications';
import { trimErrorVars, trimPayloadForHistory, trimPresentationForHistory } from '@/shared/scan/history-trim';
import type { ScanPayload, VtStats } from '@/shared/scan/legacy-payload';
import { resolveVtStats } from '@/shared/scan/peer-slot-read';
import {
  localStorage,
  NOTIFY_CONTEXT_KEY,
  NOTIFY_NEWS_KEY,
  NOTIFY_QUEUED_KEY,
  storageGet,
  type ContextScanResult,
} from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import { logBackgroundError } from '@/shared/log-background-error';

export { APP_NAME } from '@/services/notifications';

export const UI_MODE_KEY = STORAGE_KEYS.uiMode;
/** Latest external scan (context menu or on-page chip) for popup/side panel on open. */
export const CONTEXT_SCAN_RESULT_KEY = STORAGE_KEYS.contextScanResult;

const POPUP_PATH = '/popup.html';
const PANEL_PATH = '/sidepanel.html';

export type UiMode = 'popup' | 'sidepanel';

let notifyQueuedEnabled = true;
let notifyNewsEnabled = true;
let notifyContextEnabled = true;
/** In-memory UI mode mirror for notification gating without extra storage reads. */
let currentUiMode: UiMode = 'popup';
/** False until the mirrors above were read from storage (cold service worker). */
let settingsHydrated = false;

// Kuyruk bildirimlerinin kullanıcı tarafından kapatılıp kapatılmadığını döndürür.
export function isNotifyQueuedEnabled(): boolean {
  return notifyQueuedEnabled;
}

// Haber/USOM bildirimlerinin etkin olup olmadığını döndürür.
export function isNotifyNewsEnabled(): boolean {
  return notifyNewsEnabled;
}

// Sağ tık menüsü tarama bildirimlerinin etkin olup olmadığını döndürür.
export function isNotifyContextEnabled(): boolean {
  return notifyContextEnabled;
}

// Bellekte tutulan güncel UI modunu (popup veya sidepanel) döndürür.
export function getCurrentUiMode(): UiMode {
  return currentUiMode;
}

/**
 * Content panel "Open in SkuldSight" — opens side panel or popup for the sender tab.
 * Requires a user gesture; may fail when Chrome blocks programmatic open.
 */
export async function openSkuldSightUi(sender: {
  tab?: { id?: number; windowId?: number } | null;
}): Promise<{ ok: boolean; mode: UiMode; error?: string }> {
  // Await only on a cold worker: waiting here can cost the caller its user gesture.
  if (!settingsHydrated) {
    await refreshSettingsFromStorage().catch((err) =>
      logBackgroundError('settings/uimode:openUiHydrate', err),
    );
  }
  const mode = getCurrentUiMode();
  try {
    if (mode === 'sidepanel') {
      const sidePanel = chrome.sidePanel as typeof chrome.sidePanel & {
        open?: (opts: { windowId?: number; tabId?: number }) => Promise<void>;
      };
      if (!sidePanel || typeof sidePanel.open !== 'function') {
        return { ok: false, mode, error: 'sidepanel_unavailable' };
      }
      const windowId = sender.tab?.windowId;
      if (windowId != null) {
        await sidePanel.open({ windowId });
        return { ok: true, mode };
      }
      const tabId = sender.tab?.id;
      if (tabId != null) {
        await sidePanel.open({ tabId });
        return { ok: true, mode };
      }
      return { ok: false, mode, error: 'missing_tab' };
    }

    const action = chrome.action as typeof chrome.action & {
      openPopup?: () => Promise<void>;
    };
    if (typeof action?.openPopup === 'function') {
      await action.openPopup();
      return { ok: true, mode };
    }
    return { ok: false, mode, error: 'popup_unavailable' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'open_failed';
    logBackgroundError('settings/uimode:openUi', err);
    return { ok: false, mode, error: message.slice(0, 120) };
  }
}

interface SettingsSnapshot {
  [NOTIFY_QUEUED_KEY]?: boolean;
  [NOTIFY_NEWS_KEY]?: boolean;
  [NOTIFY_CONTEXT_KEY]?: boolean;
  [UI_MODE_KEY]?: string;
  vtUiLang?: string;
}

// Storage'dan okunan bildirim tercihlerini bellek state'ine yazar.
function applySettingsSnapshot(data: SettingsSnapshot): void {
  const src = data || {};
  notifyQueuedEnabled = src[NOTIFY_QUEUED_KEY] !== false;
  notifyNewsEnabled = src[NOTIFY_NEWS_KEY] !== false;
  notifyContextEnabled = src[NOTIFY_CONTEXT_KEY] !== false;
  // Background service worker'da `t()` çağırabilmek için (bildirim metinleri) dili senkron tut.
  setLang(resolveUiLang(src.vtUiLang));
}

// Bildirim ve UI modu ayarlarını storage'dan yeniden yükler.
export async function refreshSettingsFromStorage(): Promise<void> {
  const data = await storageGet([
    NOTIFY_QUEUED_KEY,
    NOTIFY_NEWS_KEY,
    NOTIFY_CONTEXT_KEY,
    UI_MODE_KEY,
    'vtUiLang',
  ]);
  applySettingsSnapshot(data);
  currentUiMode = data[UI_MODE_KEY] === 'sidepanel' ? 'sidepanel' : 'popup';
  settingsHydrated = true;
}

/** SW cold-start: hydrate language and notification preferences before notifying. */
export async function ensureUiLangHydrated(): Promise<void> {
  if (!settingsHydrated) {
    await refreshSettingsFromStorage();
    return;
  }
  const data = await storageGet(['vtUiLang']);
  setLang(resolveUiLang(data.vtUiLang));
}

// chrome.storage.onChanged ile gelen bildirim tercihi değişikliklerini uygular.
function applySettingChanges(changes: Record<string, chrome.storage.StorageChange>): void {
  if (changes[NOTIFY_QUEUED_KEY]) {
    notifyQueuedEnabled = changes[NOTIFY_QUEUED_KEY].newValue !== false;
  }
  if (changes[NOTIFY_NEWS_KEY]) {
    notifyNewsEnabled = changes[NOTIFY_NEWS_KEY].newValue !== false;
  }
  if (changes[NOTIFY_CONTEXT_KEY]) {
    notifyContextEnabled = changes[NOTIFY_CONTEXT_KEY].newValue !== false;
  }
  if (changes.vtUiLang) {
    setLang(resolveUiLang(changes.vtUiLang.newValue));
  }
}

// Popup moduna geçerken açık kalmış global side panel'i kapatır.
async function closeGlobalSidePanel(): Promise<void> {
  const sidePanel = chrome.sidePanel as typeof chrome.sidePanel & {
    close?: (opts: { windowId: number }) => Promise<void>;
  };
  if (!sidePanel || typeof sidePanel.close !== 'function') {
    return;
  }
  try {
    const win = await chrome.windows.getLastFocused();
    if (win?.id != null) {
      await sidePanel.close({ windowId: win.id });
    }
  } catch {
    // side panel may already be closed
  }
}

// Context menü veya sayfa içi chip kaynaklı taramaların popup açılışında gösterilmesi gerekip gerekmediğini belirler.
export function isExternalScanPersistSource(source: string): boolean {
  return source === 'context' || source === 'content';
}

// Taramanın sağ tık context menüsünden başlatılıp başlatılmadığını kontrol eder.
export function isContextMenuScanSource(source: string): boolean {
  return source === 'context';
}

// Popup veya sidepanel moduna geçiş yapar; chrome.action ve sidePanel API'lerini buna göre yapılandırır.
// `closePanel` yalnız kullanıcı modu değiştirince verilir: worker her uyandığında bu ayar yeniden
// uygulanır ve elle açılmış paneli kapatmamalıdır.
export async function applyUiMode(mode: UiMode, opts: { closePanel?: boolean } = {}): Promise<void> {
  currentUiMode = mode === 'sidepanel' ? 'sidepanel' : 'popup';
  const isPanel = mode === 'sidepanel';
  if (!chrome.sidePanel) {
    try {
      await chrome.action.setPopup({ popup: POPUP_PATH });
    } catch {
      // action API may be unavailable
    }
    return;
  }
  try {
    if (isPanel) {
      await chrome.action.setPopup({ popup: '' });
      await chrome.sidePanel.setOptions({ path: PANEL_PATH, enabled: true });
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    } else {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
      await chrome.action.setPopup({ popup: POPUP_PATH });
      if (opts.closePanel) {
        await closeGlobalSidePanel();
      }
    }
  } catch (err) {
    logBackgroundError('settings:uimode:applyUiMode', err);
    try {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
    } catch {
      // ignore
    }
    try {
      await chrome.action.setPopup({ popup: POPUP_PATH });
    } catch {
      // ignore
    }
  }
}

// Storage'daki UI modu tercihini okuyup chrome API'lerine uygular.
export async function refreshUiModeFromStorage(): Promise<void> {
  const mode = (await localStorage.getItem(UI_MODE_KEY)) === 'sidepanel' ? 'sidepanel' : 'popup';
  currentUiMode = mode;
  await applyUiMode(mode);
}

/** Outcome of the panel opened for the latest context-menu click, and its window. */
let contextPanel: Promise<boolean> = Promise.resolve(false);
let contextWindowId: number | undefined;

/**
 * Opens the side panel for a context-menu scan. Call it synchronously from the
 * click listener. When the panel does not open, the scan falls back to a notification.
 */
export function openContextScanPanel(panelMode: boolean, windowId?: number): void {
  contextWindowId = windowId;
  contextPanel = Promise.resolve(false);
  const sidePanel = chrome.sidePanel as
    | { open?: (opts: { windowId: number }) => Promise<void> }
    | undefined;
  if (!panelMode || windowId == null || typeof sidePanel?.open !== 'function') {
    return;
  }
  try {
    contextPanel = Promise.resolve(sidePanel.open({ windowId })).then(
      () => true,
      (err) => {
        logBackgroundError('settings/uimode:contextPanel', err);
        return false;
      },
    );
  } catch (err) {
    logBackgroundError('settings/uimode:contextPanel', err);
  }
}

const VERDICT_KEYS = {
  malicious: 'panelVerdictMalicious',
  suspicious: 'panelVerdictSuspicious',
  clean: 'panelVerdictClean',
} as const;

// Sağ tık menüsü taramasının sonucunu, yan panelde görünmüyorsa chrome bildirimi olarak gösterir.
export async function notifyContextMenuScanOutcome(payload: ScanPayload | null | undefined): Promise<void> {
  const windowId = contextWindowId;
  const panelOpen = await contextPanel;
  await refreshSettingsFromStorage();
  if (panelOpen || !notifyContextEnabled) {
    return;
  }
  const options = { replaceId: contextNotificationId(windowId) };
  if (!payload?.ok) {
    showNotification('context', APP_NAME, resolveErrorMessage(payload), options);
    return;
  }
  // Overall verdict first: VirusTotal alone may say 0 while another source says malicious.
  const level = String(payload.presentation?.aggregateThreat ?? payload.threatLevel ?? '');
  const verdict = t(
    level in VERDICT_KEYS
      ? VERDICT_KEYS[level as keyof typeof VERDICT_KEYS]
      : 'panelVerdictUnknown',
  );
  const lines = [String(payload.ioc || '').slice(0, 120)];
  const vtOk = payload.presentation?.cards?.some((card) => card.id === 'vt' && card.status === 'ok');
  const stats: Partial<VtStats> | null | undefined = vtOk ? resolveVtStats(payload) : null;
  if (stats) {
    lines.push(
      t('notifyContextScanResult', {
        malicious: Number(stats.malicious) || 0,
        suspicious: Number(stats.suspicious) || 0,
        undetected: Number(stats.undetected) || 0,
      }),
    );
  }
  showNotification('context', `${APP_NAME} — ${verdict}`, lines.filter(Boolean).join('\n'), options);
}

// Context veya sayfa içi chip tarama sonucunu popup/sidepanel açılışında gösterilmek üzere storage'a yazar.
export async function persistContextScanResult(
  payload: ScanPayload | null | undefined,
  rawIoc?: string | null,
): Promise<void> {
  const row: ContextScanResult = {
    ioc: rawIoc != null ? String(rawIoc).trim().slice(0, 2000) : '',
    ts: Date.now(),
    payload:
      payload?.ok
        ? (trimPayloadForHistory(payload) as ContextScanResult['payload'])
        : payload && typeof payload === 'object'
          ? (() => {
              const errorVars = trimErrorVars(
                payload.errorVars && typeof payload.errorVars === 'object'
                  ? (payload.errorVars as Record<string, string | number>)
                  : undefined,
              );
              return {
                ok: false as const,
                ioc: String(payload.ioc || '').slice(0, 2048),
                iocKind: payload.iocKind,
                // A failed peer can coexist with still-pending peers during streaming.
                presentation: trimPresentationForHistory(payload.presentation) ?? undefined,
                error: payload.error
                  ? String(payload.error).slice(0, 500)
                  : 'Scan failed',
                errorKey: payload.errorKey
                  ? String(payload.errorKey).slice(0, 80)
                  : 'errorScanFailed',
                ...(errorVars ? { errorVars } : {}),
              };
            })()
          : { ok: false, error: 'Scan failed', errorKey: 'errorScanFailed' },
  };
  if (!row.ioc && row.payload?.ioc) {
    row.ioc = String(row.payload.ioc);
  }
  await localStorage.setItem(CONTEXT_SCAN_RESULT_KEY, row);
}

/**
 * Applies a partial refresh to the stored "last result" when it is still the same
 * IOC. A row with pending peers belongs to a running scan, which will rewrite it.
 */
export async function refreshContextScanResult(
  ioc: string,
  iocKind: string,
  result: ScanPayload,
): Promise<void> {
  const row = (await localStorage.getItem(CONTEXT_SCAN_RESULT_KEY)) as ContextScanResult | null;
  const payload = row?.payload as ScanPayload | undefined;
  if (!row || !payload || payload.ioc !== ioc || payload.iocKind !== iocKind || hasAnyPendingPeer(payload)) {
    return;
  }
  const updated = refreshStoredPayload(payload, result);
  if (!updated) return;
  // `refreshed`: open surfaces already show the richer live copy and must not reload this one.
  await localStorage.setItem(CONTEXT_SCAN_RESULT_KEY, {
    ...row,
    payload: updated as ContextScanResult['payload'],
    refreshed: true,
  });
}

// Storage değişikliklerini dinler; bildirim tercihleri, UI modu ve rate limit güncellemelerini uygular.
function handleStorageChanges(
  changes: Record<string, chrome.storage.StorageChange>,
  area: string,
): void {
  if (area !== 'local') {
    return;
  }
  applySettingChanges(changes);
  if (changes[UI_MODE_KEY]) {
    const mode = changes[UI_MODE_KEY].newValue === 'sidepanel' ? 'sidepanel' : 'popup';
    currentUiMode = mode;
    void applyUiMode(mode, { closePanel: true }).catch((err) => logBackgroundError('settings/uimode:applyUiMode', err));
  }
  if (changes[INTEGRATION_RATE_LIMITS_KEY]) {
    void applyStorageConfig().catch((err) => logBackgroundError('settings/uimode:rateLimits', err));
  }
}

// Modül başlangıcında storage listener'ı kaydeder ve mevcut ayarları yükler.
export function initSettingsUiMode(): void {
  chrome.storage.onChanged.addListener(handleStorageChanges);
  void refreshSettingsFromStorage().catch((err) =>
    logBackgroundError('settings/uimode:refreshSettings', err),
  );
  void refreshUiModeFromStorage().catch((err) =>
    logBackgroundError('settings/uimode:refreshUiMode', err),
  );
  void applyStorageConfig().catch((err) => logBackgroundError('settings/uimode:applyStorageConfig', err));
}
