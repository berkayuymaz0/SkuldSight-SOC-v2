// Options topbar — açık/koyu tema geçişi.

import { t } from '@/i18n';
import { storageSet } from '@/shared/storage-gateway';

import { applyOptionsTheme } from './settings';
import { dom } from './state';

function syncThemeIcons(theme: 'light' | 'dark'): void {
  const sun = dom.themeIconSun;
  const moon = dom.themeIconMoon;
  if (sun && moon) {
    sun.hidden = theme === 'light';
    moon.hidden = theme !== 'light';
  }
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
  syncThemeIcons(current);

  dom.btnThemeToggle?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    applyOptionsTheme(next);
    syncThemeIcons(next);
    void storageSet({ vtPopupTheme: next });
  });
}
