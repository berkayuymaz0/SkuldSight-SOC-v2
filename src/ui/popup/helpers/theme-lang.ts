// Tema, dil, maskot balonu, bağlantı durumu ve popup i18n yenileme.

import { lang, t } from '@/i18n';
import { normalizeApiKeyTtlDays } from '@/shared/core';
import { API_KEY_TTL_DAYS_KEY } from '@/shared/storage-keys';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import { applyI18n } from '@/shared/summary';
import { applyExtensionVersionLabels, getExtensionVersion } from '@/shared/extension-version';
import { MASCOT_BUBBLES } from '@/ui/popup/mascot-bubbles';
import { dom, popupState } from '@/ui/popup/state';
import { logPopupError } from './safe-log';
import { refreshVtConnectionUi, loadVtApiKeyState, applyNoKeyHint } from './vt-status-cache';
import { syncFileActionButtonLabel } from '@/ui/popup/scan/file-input';
import {
  getActiveScanPresetId,
  syncPresetButtons,
  updateScanCompactPreview,
} from './scan-form';

// Geçerli açık veya koyu tema tercihini döndürür.
export function getPopupTheme(): 'light' | 'dark' {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

// Tema geçiş düğmesinin erişilebilirlik etiketini günceller.
export function syncThemeToggleLabels(): void {
  if (!dom.btnThemeToggle) {
    return;
  }
  const theme = getPopupTheme();
  const label = theme === 'light' ? t('themeSwitchToDark') : t('themeSwitchToLight');
  dom.btnThemeToggle.setAttribute('aria-label', label);
  dom.btnThemeToggle.title = label;
}

// Açık/koyu temayı DOM'a uygular, ikonları ve storage'ı senkronize eder.
export function setPopupTheme(theme: string, writeStorage: boolean): void {
  const th = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', th);
  const sun = document.querySelector('.theme-icon-sun') as HTMLElement | null;
  const moon = document.querySelector('.theme-icon-moon') as HTMLElement | null;
  if (sun && moon) {
    if (th === 'light') {
      sun.hidden = true;
      moon.hidden = false;
    } else {
      sun.hidden = false;
      moon.hidden = true;
    }
  }
  if (dom.btnThemeToggle) {
    dom.btnThemeToggle.setAttribute('aria-pressed', th === 'light' ? 'true' : 'false');
  }
  syncThemeToggleLabels();
  if (writeStorage) {
    void storageSet({ vtPopupTheme: th });
  }
}

// Dil seçici etiketini TR veya EN olarak günceller.
export function syncLangToggleLabel(): void {
  if (!dom.langToggleLabel) {
    return;
  }
  dom.langToggleLabel.textContent = lang() === 'tr' ? 'TR' : 'EN';
}

/** Saves the other language; every open surface, this one included, redraws from the storage event. */
export async function toggleUiLang(): Promise<void> {
  await storageSet({ vtUiLang: lang() === 'tr' ? 'en' : 'tr' });
}

// Eklenti ayarlar sayfasını açar.
export function openOptions(hash?: string): void {
  const normalized =
    typeof hash === 'string' && hash.length > 0 ? hash.replace(/^#/, '') : '';
  const url = chrome.runtime.getURL(`options.html${normalized ? `#${normalized}` : ''}`);
  if (chrome.runtime.openOptionsPage && !normalized) {
    void chrome.runtime.openOptionsPage().catch(() => {
      window.open(url);
    });
    return;
  }
  void showOpenOptions(url).then(async (shown) => {
    // Not window.open: a page opened that way can come up without the extension APIs, and stays empty.
    if (!shown) await chrome.tabs.create({ url });
  }).catch((err) => logPopupError('popup:openOptions', err));
}

/** Moves an open settings tab to `url`. `getContexts` (Chrome 116+) needs no permission. */
async function showOpenOptions(url: string): Promise<boolean> {
  if (!chrome.runtime.getContexts) {
    return false;
  }
  try {
    const page = url.split('#')[0]!;
    const open = (await chrome.runtime.getContexts({ contextTypes: ['TAB' as chrome.runtime.ContextType] }))
      .find(({ documentUrl, tabId }) => documentUrl?.split('#')[0] === page && tabId >= 0);
    if (!open) {
      return false;
    }
    // The same address again would reload the page and lose what was typed there.
    await chrome.tabs.update(open.tabId, { active: true, ...(open.documentUrl === url ? {} : { url }) });
    await chrome.windows.update(open.windowId, { focused: true });
    return true;
  } catch (err) {
    logPopupError('popup:openOptions', err);
    return false;
  }
}

// Maskot konuşma balonu için sıradaki esprili veya teknik metni seçer.
function pickMascotBubbleText(): string {
  const bubbleLang = lang() === 'tr' ? 'tr' : 'en';
  const packs = MASCOT_BUBBLES[bubbleLang] ?? MASCOT_BUBBLES.en;
  const humorPool = Array.isArray(packs.humor) ? packs.humor : [];
  const technicalGroups = (packs.technical ?? {}) as Record<string, readonly string[]>;
  const technicalKeys = Object.keys(technicalGroups).filter((k) => technicalGroups[k]!.length > 0);
  const shouldShowTechnical = popupState.nextBubbleKind === 'technical' && technicalKeys.length > 0;
  let pool: readonly string[] = humorPool;
  if (shouldShowTechnical) {
    const key = technicalKeys[popupState.nextTechnicalCategoryIndex % technicalKeys.length]!;
    pool = technicalGroups[key] ?? humorPool;
    popupState.nextTechnicalCategoryIndex = (popupState.nextTechnicalCategoryIndex + 1) % technicalKeys.length;
    popupState.nextBubbleKind = 'humor';
  } else {
    popupState.nextBubbleKind = technicalKeys.length > 0 ? 'technical' : 'humor';
  }
  if (!pool.length) {
    return '';
  }
  if (pool.length === 1) {
    popupState.lastMascotBubbleIndex = 0;
    return pool[0]!;
  }
  let idx = Math.floor(Math.random() * pool.length);
  if (idx === popupState.lastMascotBubbleIndex) {
    idx = (idx + 1) % pool.length;
  }
  popupState.lastMascotBubbleIndex = idx;
  return pool[idx]!;
}

// Maskot balonundaki metni yeniler.
export function refreshMascotBubbleText(): void {
  if (!dom.mascotBubble) {
    return;
  }
  dom.mascotBubble.textContent = pickMascotBubbleText();
}

// Bağlantı durumu rozetinin metnini mevcut CSS sınıfına göre günceller.
export function refreshConnStatusLabels(): void {
  if (!dom.connStatus || dom.connStatus.hidden) {
    return;
  }
  if (dom.connStatus.classList.contains('conn-status-ok')) {
    dom.connStatus.textContent = t('popupConnOk');
  } else if (dom.connStatus.classList.contains('conn-status-bad')) {
    dom.connStatus.textContent = t(dom.connStatus.dataset.failKey || 'popupConnFail');
  } else if (dom.connStatus.classList.contains('conn-status-checking')) {
    dom.connStatus.textContent = t('popupConnChecking');
  }
}

// API anahtarı varsa VirusTotal bağlantısını otomatik test eder.
export async function runAutoConnectionTest(force = false): Promise<void> {
  await refreshVtConnectionUi(force);
}

// Süresi dolmuş API anahtarını temizler ve anahtar yok uyarısını gösterir.
export async function checkKeyAndHint(): Promise<void> {
  const [{ hasKey, expired }, ttlData] = await Promise.all([
    loadVtApiKeyState(),
    storageGet([API_KEY_TTL_DAYS_KEY]),
  ]);
  applyNoKeyHint(
    hasKey,
    expired,
    normalizeApiKeyTtlDays(ttlData[API_KEY_TTL_DAYS_KEY]),
  );
}

// Popup'taki tüm çeviri metinlerini ve erişilebilirlik etiketlerini yeniler.
export async function applyPopupLang(): Promise<void> {
  applyI18n(document, t, { titleKey: 'popupTitle' });
  const version = getExtensionVersion();
  applyExtensionVersionLabels(document, version ? t('appVersion', { version }) : undefined);
  // data-i18n-title would overwrite long tips; re-apply tip titles after i18n.
  syncPresetButtons(getActiveScanPresetId());
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const isMac =
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '') ||
    nav.userAgentData?.platform === 'macOS';
  const kbdLabel = t(isMac ? 'kbdScanMac' : 'kbdScan');
  if (dom.input) {
    dom.input.title = kbdLabel;
    dom.input.setAttribute('aria-keyshortcuts', isMac ? 'Meta+Enter' : 'Control+Enter');
  }
  if (dom.btnScanInputExpand) {
    dom.btnScanInputExpand.setAttribute('aria-label', t('scanInputCompactHint'));
  }
  if (dom.btnScanInputCollapse) {
    dom.btnScanInputCollapse.setAttribute('aria-label', t('scanCollapseInput'));
    dom.btnScanInputCollapse.title = t('scanCollapseInput');
  }
  if (dom.inputSurfaceCard?.classList.contains('is-compact')) {
    updateScanCompactPreview();
  }
  if (dom.btnResultClose) {
    dom.btnResultClose.setAttribute('aria-label', t('closeResult'));
  }
  if (dom.btnScan && dom.btnScan.getAttribute('aria-busy') !== 'true') {
    dom.btnScan.textContent = t('scan');
  } else if (dom.btnScan) {
    dom.btnScan.textContent = t('scanning');
  }
  refreshConnStatusLabels();
  syncThemeToggleLabels();
  syncFileActionButtonLabel();
}
