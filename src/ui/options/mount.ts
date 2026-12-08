// Options sayfası mount: form dinleyicileri ve storage senkronu.

import { refreshDynamicDomRefs } from './state';
import { bindNewsSourcesForm } from './news-sources';
import { bindCopySummaryForm, bindUiModePicker, mountCopySummarySections } from './settings';
import { buildOptionsTemplates } from './templates';
import { bindAllOptionsListeners } from './mount-bindings';
import { loadInitialSettings } from './mount-load-settings';
import {
  bindOptionsTabs,
  getActiveOptionsTab,
  onOptionsTabChange,
  restoreOptionsTabs,
  trySetActiveOptionsTab,
} from './tabs';
import { bindConfirmDialog } from './confirm-dialog';
import { bindUnsavedBar, initFormDirtyTracking } from './form-dirty';
import { bindSetupChecklist } from './onboarding';
import { bindDataPanel } from './data-panel';
import { bindOptionsThemeToggle } from './theme-toggle';
import { bindApiKeyVisibilityToggles } from './key-visibility';

let dashboardMountPromise: Promise<void> | null = null;
let optionsListenersBound = false;

/** Lazy-load React analytics dashboard only when the analytics tab is active. */
function ensureDashboardMounted(): Promise<void> {
  if (getActiveOptionsTab() !== 'analytics') {
    return Promise.resolve();
  }
  if (!dashboardMountPromise) {
    dashboardMountPromise = import('./dashboard')
      .then(({ mountDashboard }) => {
        mountDashboard(document.getElementById('dashboard-root'));
      })
      .catch((err) => {
        dashboardMountPromise = null;
        console.error('[SkuldSight:options:dashboard:boot]', err);
      });
  }
  return dashboardMountPromise;
}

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

  if (!optionsListenersBound) {
    optionsListenersBound = true;
    bindConfirmDialog();
    bindOptionsTabs();
    onOptionsTabChange((tab) => {
      if (tab === 'analytics') {
        void ensureDashboardMounted();
      }
    });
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
  }

  try {
    await loadInitialSettings();
    await restoreOptionsTabs();
  } catch (err) {
    console.error('[SkuldSight:options:storage]', err);
  }

  await ensureDashboardMounted();
}
