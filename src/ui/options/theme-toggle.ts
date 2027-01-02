// Options topbar — açık/koyu tema geçişi.

import { t } from '@/i18n';
import { storageSet } from '@/shared/storage-gateway';

import { applyOptionsTheme } from './settings';
import { dom } from './state';

/** Icon visibility follows html[data-theme] in CSS; `hidden` has no effect on SVG. */
function syncThemeToggleLabel(theme: 'light' | 'dark'): void {
  if (dom.btnThemeToggle) {
    dom.btnThemeToggle.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
    dom.btnThemeToggle.setAttribute(
      'aria-label',
      theme === 'light' ? t('themeSwitchToDark') : t('themeSwitchToLight'),
    );
  }
}

/** Tema toggle düğmesini bağlar. */
export function bindOptionsThemeToggle(): void {
  const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  syncThemeToggleLabel(current);

  dom.btnThemeToggle?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    applyOptionsTheme(next);
    syncThemeToggleLabel(next);
    void storageSet({ vtPopupTheme: next });
  });
}
