// Options — API anahtarı göster/gizle düğmeleri.
// ADR-012: kayıtlı anahtar SW vault’ta kalır; alan boşken Show anlamsızdır.
// Yalnızca kullanıcı yeni bir anahtar yapıştırdığında type toggle işe yarar.

import { t } from '@/i18n';

import { dom } from './state';

type TogglePair = {
  btn: HTMLButtonElement;
  input: HTMLInputElement;
};

const pairs: TogglePair[] = [];

function syncButtonChrome(btn: HTMLButtonElement, input: HTMLInputElement): void {
  const hasTypedValue = Boolean(input.value.trim());
  const visible = input.type === 'text';

  btn.disabled = !hasTypedValue;
  btn.setAttribute('aria-pressed', visible ? 'true' : 'false');

  if (!hasTypedValue) {
    // Vaulted / empty: cannot reveal; reset to password for next paste.
    if (input.type !== 'password') {
      input.type = 'password';
    }
    btn.textContent = t('optShowApiKey');
    btn.setAttribute('aria-label', t('optShowApiKey'));
    btn.title = t('optApiKeyShowDisabledHint');
    return;
  }

  btn.removeAttribute('title');
  btn.textContent = visible ? t('optHideApiKey') : t('optShowApiKey');
  btn.setAttribute('aria-label', visible ? t('optHideApiKey') : t('optShowApiKey'));
}

function bindToggle(btn: HTMLButtonElement | null, input: HTMLInputElement | null): void {
  if (!btn || !input) {
    return;
  }
  pairs.push({ btn, input });

  btn.addEventListener('click', () => {
    if (!input.value.trim()) {
      return;
    }
    input.type = input.type === 'password' ? 'text' : 'password';
    syncButtonChrome(btn, input);
  });

  input.addEventListener('input', () => {
    syncButtonChrome(btn, input);
  });

  syncButtonChrome(btn, input);
}

/** VT ve Abuse API anahtarı görünürlük düğmelerini bağlar. */
export function bindApiKeyVisibilityToggles(): void {
  pairs.length = 0;
  bindToggle(dom.btnToggleVtKey, dom.apiKey);
  bindToggle(dom.btnToggleAbuseKey, dom.abuseApiKey);
  bindToggle(dom.btnToggleUrlscanKey, dom.urlscanApiKey);
}

const placeholderKeys = new Map<HTMLInputElement, string>();

/** Remembers which hint the field shows, so a language change needs no new vault question. */
export function setKeyPlaceholder(input: HTMLInputElement, key: string): void {
  placeholderKeys.set(input, key);
  input.placeholder = t(key);
}

/** Dil / vault hydrate sonrası etiket, ipucu ve disabled durumunu yeniler. */
export function refreshApiKeyVisibilityToggles(): void {
  for (const [input, key] of placeholderKeys) {
    input.placeholder = t(key);
  }
  for (const { btn, input } of pairs) {
    syncButtonChrome(btn, input);
  }
}
