// Options sayfası — storage'dan ilk ayar yüklemesi.

import {
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
  normalizeIntegrationEnabledMap,
  resolveIntegrationEnabledRaw,
} from '@/shared/integrations/catalog';
import { DEFAULT_RATE_LIMITS, INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import {
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  NOTIFY_CONTEXT_KEY,
  NOTIFY_NEWS_KEY,
  NOTIFY_QUEUED_KEY,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
import { STORAGE_KEYS } from '@/shared/core';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary';

import { hydrateNewsSourcePrefs } from './news-sources';
import { renderAnalytics } from './analytics';
import { resetFormDirtyState } from './form-dirty';
import { refreshAllIntegrationStatus } from './integration-status';
import { setIntegrationEnabledToForm } from './integrations';
import { notifySetupChecklistRefresh } from './onboarding';
import {
  ANALYTICS_KEY,
  COPY_SUMMARY_CONFIG_KEY,
  COPY_SUMMARY_FIELDS_KEY,
  OPTIONS_DASHBOARD_KEYS,
  SCAN_PRESETS_KEY,
  dom,
  state,
} from './state';
import {
  applyOptionsLang,
  applyOptionsTheme,
  loadStoredApiKeys,
  normalizeScanPresetsStorage,
  renderPresetInputs,
  setCopySummaryConfigToForm,
  setIntegrationRateLimitsToForm,
  setLang,
  storageGet,
  syncUiModeInputs,
  updateAllRateLimitLabels,
  initPageIocListsUi,
  setPageIocListsFromStorage,
  refreshPageIocListsI18n,
  setPageIocAppearanceFromStorage,
  syncPageIocControlsEnabled,
  syncPageIocRequirementCallout,
} from './settings';

/** Sayfa açılışında storage'dan tüm ayarları okuyup UI'ya uygular. */
export async function loadInitialSettings(): Promise<void> {
  const keys = [
    VT_API_KEY,
    VT_API_KEY_SAVED_AT,
    'vtUiLang',
    INTEGRATION_RATE_LIMITS_KEY,
    INTEGRATION_ENABLED_KEY,
    INTEGRATION_ENABLED_KEY_LEGACY,
    STORAGE_KEYS.uiMode,
    'vtBatchUseAbuse',
    NOTIFY_QUEUED_KEY,
    NOTIFY_NEWS_KEY,
    NOTIFY_CONTEXT_KEY,
    'vtContentIocBadges',
    STORAGE_KEYS.scanFullUrls,
    'vtDomainBadgeBlacklist',
    'vtDomainBadgeWhitelist',
    'vtContentIocListMode',
    'vtContentIocKinds',
    'vtContentIocDensity',
    'vtContentIocChip',
    'vtPopupTheme',
    ABUSE_API_KEY,
    ABUSE_API_KEY_SAVED_AT,
    SCAN_PRESETS_KEY,
    COPY_SUMMARY_CONFIG_KEY,
    COPY_SUMMARY_FIELDS_KEY,
    STORAGE_KEYS.newsSourcePrefs,
    ...OPTIONS_DASHBOARD_KEYS,
  ];

  const data = await storageGet(keys);
  const nextLang = data.vtUiLang === 'tr' ? 'tr' : 'en';
  setLang(nextLang);
  if (dom.uiLang) {
    dom.uiLang.value = nextLang;
  }
  applyOptionsTheme(data.vtPopupTheme === 'light' ? 'light' : 'dark');
  applyOptionsLang();
  initPageIocListsUi();
  hydrateNewsSourcePrefs(data[STORAGE_KEYS.newsSourcePrefs]);
  resetFormDirtyState('news-sources-form');

  await loadStoredApiKeys(data);

  const limits =
    (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
    DEFAULT_RATE_LIMITS;
  setIntegrationRateLimitsToForm(limits);
  setIntegrationEnabledToForm(
    normalizeIntegrationEnabledMap(resolveIntegrationEnabledRaw(data)),
  );

  syncUiModeInputs(data[STORAGE_KEYS.uiMode] === 'sidepanel' ? 'sidepanel' : 'popup');
  if (dom.batchUseAbuse) {
    dom.batchUseAbuse.checked = data.vtBatchUseAbuse !== false;
  }
  if (dom.notifyQueued) {
    dom.notifyQueued.checked = data[NOTIFY_QUEUED_KEY] !== false;
  }
  if (dom.notifyNews) {
    dom.notifyNews.checked = data[NOTIFY_NEWS_KEY] !== false;
  }
  if (dom.notifyContext) {
    dom.notifyContext.checked = data[NOTIFY_CONTEXT_KEY] !== false;
  }
  if (dom.contentIocBadges) {
    dom.contentIocBadges.checked = data.vtContentIocBadges !== false;
  }
  if (dom.scanFullUrls) {
    dom.scanFullUrls.checked = data[STORAGE_KEYS.scanFullUrls] === true;
  }
  setPageIocListsFromStorage({
    mode: data.vtContentIocListMode,
    blacklist: data.vtDomainBadgeBlacklist,
    whitelist: data.vtDomainBadgeWhitelist,
  });
  setPageIocAppearanceFromStorage({
    kinds: data.vtContentIocKinds,
    density: data.vtContentIocDensity,
    chip: data.vtContentIocChip,
  });
  refreshPageIocListsI18n();
  syncPageIocControlsEnabled(data.vtContentIocBadges !== false);
  syncPageIocRequirementCallout();
  resetFormDirtyState('page-badges-form');
  resetFormDirtyState('vt-integration-form');
  resetFormDirtyState('abuse-integration-form');
  resetFormDirtyState('usom-integration-form');

  setCopySummaryConfigToForm(
    resolveCopySummaryConfigFromStorage(data as Record<string, unknown>),
  );
  resetFormDirtyState('copy-summary-form');
  renderPresetInputs(normalizeScanPresetsStorage(data[SCAN_PRESETS_KEY]));
  updateAllRateLimitLabels();

  await refreshAllIntegrationStatus();
  notifySetupChecklistRefresh();

  state.lastAnalyticsSnapshot = {
    analytics: data[ANALYTICS_KEY],
    batches: data.vtBatchHistory,
  };
  renderAnalytics(data[ANALYTICS_KEY], data.vtBatchHistory, true);
}
