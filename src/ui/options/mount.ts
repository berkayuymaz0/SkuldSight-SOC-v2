// Options sayfası mount: form dinleyicileri ve storage senkronu.

import { refreshDynamicDomRefs } from './state';
import { bindNewsSourcesForm } from './news-sources';
import { bindCopySummaryForm, bindUiModePicker, mountCopySummarySections } from './settings';
import { buildOptionsTemplates } from './templates';
import { bindAllOptionsListeners } from './mount-bindings';
import { loadInitialSettings } from './mount-load-settings';
import { bindOptionsTabs, restoreOptionsTabs, trySetActiveOptionsTab } from './tabs';
import { bindConfirmDialog } from './confirm-dialog';
import { bindUnsavedBar, initFormDirtyTracking } from './form-dirty';
import { bindSetupChecklist } from './onboarding';
import { bindDataPanel } from './data-panel';
import { bindOptionsThemeToggle } from './theme-toggle';
import { bindApiKeyVisibilityToggles } from './key-visibility';
import { mountDashboard } from './dashboard';

function bindGeneralAnchorNav(): void {
  document.querySelectorAll<HTMLAnchorElement>('.general-anchor-link').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const target = link.getAttribute('href');
      void trySetActiveOptionsTab('general').then(() => {
        if (target) {
          document.querySelector(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  });
}

/** Options sayfasının tam bootstrap'i: şablon, dinleyiciler ve ilk hydrate. */
export async function mountOptions(): Promise<void> {
  buildOptionsTemplates();
  mountCopySummarySections();
  refreshDynamicDomRefs();

  bindConfirmDialog();
  bindOptionsTabs();
  bindGeneralAnchorNav();
  initFormDirtyTracking();
  bindUnsavedBar();
  bindApiKeyVisibilityToggles();
  bindSetupChecklist();
  bindDataPanel();
  bindOptionsThemeToggle();
  bindAllOptionsListeners();
  bindUiModePicker();
  bindCopySummaryForm();
  bindNewsSourcesForm();

  try {
    await loadInitialSettings();
    await restoreOptionsTabs();
  } catch {
    // storage unavailable
  }

  mountDashboard(document.getElementById('dashboard-root'));
}
