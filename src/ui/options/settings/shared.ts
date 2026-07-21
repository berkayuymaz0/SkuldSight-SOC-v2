// Options ayar formları — paylaşılan form yardımcıları ve toast.

import { t as i18nT, lang, setLang } from '@/i18n';
import { applyI18n } from '@/shared/summary';
import { showUiToast } from '@/shared/ui-toast';

import { refreshApiKeyVisibilityToggles } from '../key-visibility';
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
  updateAllRateLimitLabels();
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
/** Analitik imza karşılaştırması için güvenli JSON serileştirme. */
export function serialize(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
/** Batch geçmiş kaydından özet sayaçlarını ve dosya adını çıkarır. */
export function summarizeBatch(batch: unknown): {
  ts: number;
  total: number;
  fileName: string;
  counts: Record<string, number>;
} | null {
  const b = batch as {
    counts?: Record<string, number>;
    ts?: number;
    total?: number;
    fileName?: string;
  } | null;
  if (!b?.counts) {
    return null;
  }
  return {
    ts: Number(b.ts) || 0,
    total: Number(b.total) || 0,
    fileName: String(b.fileName || ''),
    counts: {
      malicious: Number(b.counts.malicious) || 0,
      suspicious: Number(b.counts.suspicious) || 0,
      clean: Number(b.counts.clean) || 0,
      error: Number(b.counts.error) || 0,
      empty: Number(b.counts.empty) || 0,
    },
  };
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
/** Grafik alanlarına erişilebilirlik yükleme bayrağı ekler veya kaldırır. */
export function setAnalyticsBusy(busy: boolean): void {
  const val = busy ? 'true' : 'false';
  dom.chartDonut?.setAttribute('aria-busy', val);
  dom.chartBars?.setAttribute('aria-busy', val);
  dom.chartTimeline?.setAttribute('aria-busy', val);
  dom.chartBatch?.setAttribute('aria-busy', val);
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
