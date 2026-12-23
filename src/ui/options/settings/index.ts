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
  revertPresetInputs,
  resetVtScanPresetsToDefaults,
  resetAbuseScanPresetsToDefaults,
} from './presets';
export {
  readIntegrationRateLimitsFromForm,
  readRateLimitsForIntegration,
  mergeIntegrationRateLimits,
  setIntegrationRateLimitsToForm,
  updateAllRateLimitLabels,
  updateRateLimitLabel,
} from './rate-limits';
export {
  saveIntegrationForm,
  type SaveIntegrationFormOptions,
} from './integration-form-save';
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
  commitPendingPageRule,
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
