// Options — API anahtarı göster/gizle düğmeleri.

import { dom } from './state';
import { t } from './settings';

function bindToggle(btn: HTMLButtonElement | null, input: HTMLInputElement | null): void {
  if (!btn || !input) {
    return;
  }
  const sync = (visible: boolean): void => {
    input.type = visible ? 'text' : 'password';
    btn.setAttribute('aria-pressed', visible ? 'true' : 'false');
    btn.textContent = visible ? t('optHideApiKey') : t('optShowApiKey');
    btn.setAttribute('aria-label', visible ? t('optHideApiKey') : t('optShowApiKey'));
  };
  btn.addEventListener('click', () => {
    sync(input.type === 'password');
  });
  sync(false);
}

/** VT ve Abuse API anahtarı görünürlük düğmelerini bağlar. */
export function bindApiKeyVisibilityToggles(): void {
  bindToggle(dom.btnToggleVtKey, dom.apiKey);
  bindToggle(dom.btnToggleAbuseKey, dom.abuseApiKey);
}
