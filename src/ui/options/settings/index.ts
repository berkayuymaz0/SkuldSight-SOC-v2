// Options ayar formları: API anahtarları, tarama preset'leri, rate limit, kopya özeti ve UI modu.

export {
  bindCopySummaryForm,
  copySummaryDirtyFingerprint,
  mountCopySummarySections,
  readCopySummaryConfigFromForm,
  refreshCopySummaryPreview,
  resetActiveCopySummaryProfile,
  setCopySummaryConfigToForm,
  setEditingCopySummaryProfile,
} from './copy-summary';
export {
  loadStoredApiKeys,
  saveApiKeyViaSw,
  clearApiKeyViaSw,
  testAbuseConnection,
  testUrlscanConnection,
  testVtConnection,
} from './api-keys';
export {
  kindLabel,
  readPresetInputs,
  renderPresetInputs,
  renderPresetMatrix,
  renderVtPresetMatrix,
  renderAbusePresetMatrix,
  resetScanPresetsToDefaults,
  resetVtScanPresetsToDefaults,
  resetAbuseScanPresetsToDefaults,
} from './presets';
export {
  readIntegrationRateLimitsFromForm,
  readRateLimitsForIntegration,
  readVtRateLimitsFromForm,
  readAbuseRateLimitsFromForm,
  mergeVtRateLimits,
  mergeAbuseRateLimits,
  mergeUsomRateLimits,
  mergeIntegrationRateLimits,
  saveIntegrationRateLimits,
  setIntegrationRateLimitsToForm,
  updateAllRateLimitLabels,
  updateRateLimitLabel,
  readUsomRateLimitsFromForm,
} from './rate-limits';
export {
  applyOptionsLang,
  applyOptionsTheme,
  chromeErrorMessage,
  setButtonBusy,
  setLang,
  showToast,
  t,
} from './shared';
export { bindUiModePicker, syncUiModeInputs } from './ui-mode';
export {
  initPageIocListsUi,
  setPageIocListsFromStorage,
  getPageIocListPayload,
  refreshPageIocListsI18n,
} from './page-ioc-lists';
export {
  setPageIocAppearanceFromStorage,
  getPageIocAppearancePayload,
  hasAnyPageIocKindEnabled,
  syncPageIocControlsEnabled,
  syncPageIocRequirementCallout,
} from './page-ioc-appearance';

export { dayKeyFromTs as dayKey } from '@/shared/core';
export { normalizeScanPresetsStorage } from '@/shared/presets';
export { storageGet, storageSet } from '@/shared/storage-gateway';
