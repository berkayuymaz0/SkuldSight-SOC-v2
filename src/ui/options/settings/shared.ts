// Options ayar formları — paylaşılan form yardımcıları ve toast.

import { t as i18nT, lang, setLang } from '@/i18n';
import { applyI18n } from '@/shared/summary';
import { applyExtensionVersionLabels, getExtensionVersion } from '@/shared/extension-version';
import { showUiToast } from '@/shared/ui-toast';

import { refreshApiKeyVisibilityToggles } from '../key-visibility';
import { refreshDataPanelCounts } from '../data-panel';
import { dom, state } from '../state';
import { updateAllRateLimitLabels } from './rate-limits';

/** i18n çeviri kısayolu; options sayfası metinleri için. */
export function t(key: string, vars?: Record<string, string | number>): string {
  return i18nT(key, vars);
}
/** Sayfa dilini uygular, başlığı ve rate limit etiketlerini günceller. */
export function applyOptionsLang(): void {
  document.documentElement.lang = lang();
  applyI18n(document, t, {
    titleKey: 'popupTitle',
    titleSuffixKey: 'optSettingsDocTitle',
  });
  const version = getExtensionVersion();
  applyExtensionVersionLabels(document, version ? t('appVersion', { version }) : undefined);
  updateAllRateLimitLabels();
  void refreshDataPanelCounts();
  // Show/Hide labels are set in JS (not data-i18n); refresh after lang apply.
  refreshApiKeyVisibilityToggles();
  // data-i18n-placeholder resets paste placeholders — restore vault presence hint
  // without wiping an in-progress draft key.
  void import('./api-keys').then((m) => m.loadStoredApiKeys({ preserveDraft: true }));
}
/** Açık/koyu temayı sayfa köküne uygular. */
export function applyOptionsTheme(theme: string): void {
  const th = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', th);
}
/** Kısa süreli kayıt veya işlem sonucu bildirimi gösterir. */
export function showToast(
  message?: string,
  tone: 'success' | 'error' | 'warn' = 'success',
): void {
  const root = dom.toast;
  if (root) {
    root.classList.remove('toast--error', 'toast--warn');
    if (tone === 'error') {
      root.classList.add('toast--error');
    } else if (tone === 'warn') {
      root.classList.add('toast--warn');
    }
  }
  showUiToast({
    message: message || t('toastSaved'),
    element: root,
    textElement: dom.toastText,
    duration: 2200,
    onHide: () => {
      state.toastTimerId = 0;
      state.toastHideTimerId = 0;
      root?.classList.remove('toast--error', 'toast--warn');
    },
  });
}
/** Form gönderim sırasında düğmeyi yükleme durumuna alır veya serbest bırakır. */
export function setButtonBusy(button: HTMLButtonElement | null, busy: boolean): void {
  if (!button) {
    return;
  }
  button.disabled = !!busy;
  button.classList.toggle('is-loading', !!busy);
  button.setAttribute('aria-busy', busy ? 'true' : 'false');
}
/** chrome.runtime.lastError mesajını önek ile birleştirir. */
export function chromeErrorMessage(prefix: string): string {
  if (!chrome.runtime?.lastError) {
    return prefix;
  }
  const detail = String(chrome.runtime.lastError.message || '').trim();
  return detail ? `${prefix}: ${detail}` : prefix;
}

export { setLang };
