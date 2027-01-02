// Options sayfası — storage'dan ilk ayar yüklemesi.

import { resolveUiLang } from '@/i18n';
import {
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
  normalizeIntegrationEnabledMap,
  resolveIntegrationEnabledRaw,
} from '@/shared/integrations/catalog';
import { DEFAULT_RATE_LIMITS, INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import {
  API_KEY_TTL_DAYS_KEY,
  CONTENT_SETTINGS_KEYS,
  NOTIFY_CONTEXT_KEY,
  NOTIFY_NEWS_KEY,
  NOTIFY_QUEUED_KEY,
} from '@/shared/storage-keys';
import { STORAGE_KEYS, normalizeApiKeyTtlDays } from '@/shared/core';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary';

import { hydrateNewsSourcePrefs } from './news-sources';
import { resetAllFormDirtyStates, resetFormDirtyState } from './form-dirty';
import { refreshAllIntegrationStatuses } from './integration-status';
import { setIntegrationEnabledToForm } from './integrations';
import { notifySetupChecklistRefresh } from './onboarding';
import { paintKeyExpiries, paintSourceStates } from './source-state';
import {
  COPY_SUMMARY_CONFIG_KEY,
  COPY_SUMMARY_FIELDS_KEY,
  SCAN_PRESETS_KEY,
  dom,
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
    INTEGRATION_RATE_LIMITS_KEY,
    INTEGRATION_ENABLED_KEY,
    INTEGRATION_ENABLED_KEY_LEGACY,
    STORAGE_KEYS.uiMode,
    STORAGE_KEYS.batchUseAbuse,
    NOTIFY_QUEUED_KEY,
    NOTIFY_NEWS_KEY,
    NOTIFY_CONTEXT_KEY,
    API_KEY_TTL_DAYS_KEY,
    ...CONTENT_SETTINGS_KEYS,
    STORAGE_KEYS.scanFullUrls,
    STORAGE_KEYS.vtUsername,
    SCAN_PRESETS_KEY,
    COPY_SUMMARY_CONFIG_KEY,
    COPY_SUMMARY_FIELDS_KEY,
    STORAGE_KEYS.newsSourcePrefs,
  ];

  const data = await storageGet(keys);
  const nextLang = resolveUiLang(data.vtUiLang);
  setLang(nextLang);
  if (dom.uiLang) {
    dom.uiLang.value = nextLang;
  }
  applyOptionsTheme(data.vtPopupTheme === 'light' ? 'light' : 'dark');
  applyOptionsLang();
  initPageIocListsUi();
  hydrateNewsSourcePrefs(data[STORAGE_KEYS.newsSourcePrefs]);
  resetFormDirtyState('news-sources-form');

  await loadStoredApiKeys();

  const limits =
    (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
    DEFAULT_RATE_LIMITS;
  setIntegrationRateLimitsToForm(limits);
  setIntegrationEnabledToForm(
    normalizeIntegrationEnabledMap(resolveIntegrationEnabledRaw(data)),
  );

  syncUiModeInputs(data[STORAGE_KEYS.uiMode] === 'sidepanel' ? 'sidepanel' : 'popup');
  if (dom.batchUseAbuse) {
    dom.batchUseAbuse.checked = data[STORAGE_KEYS.batchUseAbuse] !== false;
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
  if (dom.apiKeyTtlDays) {
    dom.apiKeyTtlDays.value = String(normalizeApiKeyTtlDays(data[API_KEY_TTL_DAYS_KEY]));
  }
  resetFormDirtyState('general-form');
  if (dom.contentIocBadges) {
    dom.contentIocBadges.checked = data.vtContentIocBadges === true;
  }
  if (dom.scanFullUrls) {
    dom.scanFullUrls.checked = data[STORAGE_KEYS.scanFullUrls] === true;
  }
  if (dom.vtUsername) {
    dom.vtUsername.value = String(data[STORAGE_KEYS.vtUsername] ?? '');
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
  syncPageIocControlsEnabled(data.vtContentIocBadges === true);
  syncPageIocRequirementCallout();
  resetFormDirtyState('page-badges-form');
  resetFormDirtyState('vt-integration-form');
  resetFormDirtyState('abuse-integration-form');
  resetFormDirtyState('urlscan-integration-form');
  resetFormDirtyState('otx-integration-form');
  resetFormDirtyState('usom-integration-form');

  setCopySummaryConfigToForm(
    resolveCopySummaryConfigFromStorage(data as Record<string, unknown>),
  );
  resetFormDirtyState('copy-summary-form');
  renderPresetInputs(normalizeScanPresetsStorage(data[SCAN_PRESETS_KEY]));
  updateAllRateLimitLabels();
  resetAllFormDirtyStates();

  await Promise.all([paintSourceStates(), paintKeyExpiries(), refreshAllIntegrationStatuses()]);
  notifySetupChecklistRefresh();
}
