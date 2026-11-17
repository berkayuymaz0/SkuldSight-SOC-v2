// Options sayfası — form olayları, storage dinleyicisi ve preset canlı güncelleme.

import { sendMessage } from '@/messaging/protocol';
import { bindAbusechOptions, areAbusechFormsClean } from './integrations/abusech';
import { bindOtxOptions } from './integrations/otx';
import {
  INTEGRATION_CATALOG,
  INTEGRATION_ENABLED_KEY,
  INTEGRATION_ENABLED_KEY_LEGACY,
  normalizeIntegrationEnabledMap,
} from '@/shared/integrations/catalog';
import { DEFAULT_RATE_LIMITS, INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import {
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  API_KEY_TTL_DAYS_KEY,
  NOTIFY_CONTEXT_KEY,
  NOTIFY_NEWS_KEY,
  NOTIFY_QUEUED_KEY,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
  URLSCAN_API_KEY,
  URLSCAN_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
import {
  normalizeScanPresetsMap,
  storagePayloadFromPresets,
} from '@/shared/presets';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary';
import { STORAGE_KEYS, normalizeApiKeyTtlDays } from '@/shared/core';

import { showConfirm } from './confirm-dialog';
import { refreshDataPanelCounts } from './data-panel';
import {
  isFormDirty,
  notifyFormSaveFailed,
  resetFormDirtyState,
  resetFormDirtyStateIfClean,
  withFormSubmit,
} from './form-dirty';
import { enqueueOptionsWrite } from './storage-write-queue';
import { storageRemove } from '@/shared/storage-gateway';
import {
  refreshAbuseIntegrationStatus,
  refreshUrlscanIntegrationStatus,
  refreshVtIntegrationStatus,
} from './integration-status';
import {
  readEnabledFromForm,
  setIntegrationEnabledToForm,
  withUpdatedEnabledFlag,
} from './integrations';
import { notifySetupChecklistRefresh } from './onboarding';
import { applyNewsSourcePrefsFromStorage } from './news-sources';
import {
  COPY_SUMMARY_CONFIG_KEY,
  COPY_SUMMARY_FIELDS_KEY,
  SCAN_PRESETS_KEY,
  dom,
  presetInputs,
  type PresetName,
} from './state';
import {
  applyOptionsLang,
  applyOptionsTheme,
  chromeErrorMessage,
  normalizeScanPresetsStorage,
  readCopySummaryConfigFromForm,
  readPresetInputs,
  refreshCopySummaryPreview,
  renderPresetInputs,
  renderPresetMatrix,
  resetAbuseScanPresetsToDefaults,
  resetActiveCopySummaryProfile,
  resetVtScanPresetsToDefaults,
  setButtonBusy,
  setCopySummaryConfigToForm,
  setEditingCopySummaryProfile,
  setIntegrationRateLimitsToForm,
  setLang,
  showToast,
  storageGet,
  storageSet,
  syncUiModeInputs,
  t,
  testAbuseConnection,
  testUrlscanConnection,
  testVtConnection,
  saveApiKeyViaSw,
  clearApiKeyViaSw,
  loadStoredApiKeys,
  updateRateLimitLabel,
  mergeIntegrationRateLimits,
  readRateLimitsForIntegration,
  getPageIocListPayload,
  setPageIocListsFromStorage,
  refreshPageIocListsI18n,
  getPageIocAppearancePayload,
  hasAnyPageIocKindEnabled,
  setPageIocAppearanceFromStorage,
  syncPageIocControlsEnabled,
  syncPageIocRequirementCallout,
} from './settings';

function refreshPresetMatrixFromForm(name: PresetName): void {
  const map = normalizeScanPresetsMap(readPresetInputs());
  renderPresetMatrix(name, map[name]);
}

function bindPresetMatrixLiveUpdate(): void {
  (['quick', 'detailed', 'analyst'] as const).forEach((name) => {
    const row = presetInputs[name];
    [row?.rel, row?.relSec, row?.engine, row?.mitre, row?.abuseReports, row?.abuseWindow, row?.abuseOverall].forEach(
      (el) => {
        el?.addEventListener('change', () => refreshPresetMatrixFromForm(name));
      },
    );
  });
}

function bindAbusePresetListeners(): void {
  (['quick', 'detailed', 'analyst'] as const).forEach((name) => {
    const row = presetInputs[name];
    row?.abuseReports?.addEventListener('change', () => {
      const on = row.abuseReports?.checked === true;
      if (row.abuseWindow) {
        row.abuseWindow.disabled = !on;
      }
      if (row.abuseOverall) {
        row.abuseOverall.disabled = !on;
      }
      refreshPresetMatrixFromForm(name);
    });
  });
}

function wirePresetRelDependencies(): void {
  (['quick', 'detailed', 'analyst'] as const).forEach((name) => {
    const row = presetInputs[name];
    row?.rel?.addEventListener('change', () => {
      if (row.relSec && row.rel) {
        row.relSec.disabled = !row.rel.checked;
        if (!row.rel.checked) {
          row.relSec.checked = false;
        }
      }
      refreshPresetMatrixFromForm(name);
    });
    if (row?.relSec) {
      row.relSec.disabled = !row.rel?.checked;
    }
  });
}

function bindRateLimitSliders(): void {
  for (const entry of INTEGRATION_CATALOG) {
    if (!entry.rateLimit) {
      continue;
    }
    const slider = document.getElementById(`rate-${entry.id}-interval`);
    slider?.addEventListener('input', () => updateRateLimitLabel(entry.id));
  }
}

function bindStorageListener(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') {
      return;
    }
    if (changes.vtUiLang) {
      const nextLang = changes.vtUiLang.newValue === 'tr' ? 'tr' : 'en';
      setLang(nextLang);
      if (dom.uiLang) {
        dom.uiLang.value = nextLang;
      }
      applyOptionsLang();
      refreshPageIocListsI18n();
    }
    // Presence/TTL markers only — do not read raw API key newValue (ADR-012).
    if (
      changes[VT_API_KEY_SAVED_AT] ||
      changes[ABUSE_API_KEY_SAVED_AT] ||
      changes[URLSCAN_API_KEY_SAVED_AT]
    ) {
      void loadStoredApiKeys({ preserveDraft: true });
      void refreshVtIntegrationStatus();
      void refreshAbuseIntegrationStatus();
      void refreshUrlscanIntegrationStatus();
      notifySetupChecklistRefresh();
    } else if (changes[VT_API_KEY] || changes[ABUSE_API_KEY] || changes[URLSCAN_API_KEY]) {
      void refreshVtIntegrationStatus();
      void refreshAbuseIntegrationStatus();
      void refreshUrlscanIntegrationStatus();
      notifySetupChecklistRefresh();
    }
    if (changes.vtPopupTheme) {
      applyOptionsTheme(changes.vtPopupTheme.newValue === 'light' ? 'light' : 'dark');
    }
    if (changes[STORAGE_KEYS.uiMode]) {
      syncUiModeInputs(changes[STORAGE_KEYS.uiMode]?.newValue === 'sidepanel' ? 'sidepanel' : 'popup');
    }
    if (changes[INTEGRATION_RATE_LIMITS_KEY]) {
      const raw = changes[INTEGRATION_RATE_LIMITS_KEY]?.newValue as
        | typeof DEFAULT_RATE_LIMITS
        | undefined;
      if (
        raw &&
        areAbusechFormsClean() && !isFormDirty('vt-integration-form') &&
        !isFormDirty('abuse-integration-form') &&
        !isFormDirty('urlscan-integration-form') && !isFormDirty('otx-integration-form') &&
        !isFormDirty('usom-integration-form')
      ) {
        setIntegrationRateLimitsToForm(raw);
      }
    }
    if (changes[INTEGRATION_ENABLED_KEY] || changes.vtIntegrationEnabled) {
      if (
        areAbusechFormsClean() && !isFormDirty('vt-integration-form') &&
        !isFormDirty('abuse-integration-form') &&
        !isFormDirty('urlscan-integration-form') && !isFormDirty('otx-integration-form') &&
        !isFormDirty('usom-integration-form')
      ) {
        const raw =
          changes[INTEGRATION_ENABLED_KEY]?.newValue ?? changes.vtIntegrationEnabled?.newValue;
        setIntegrationEnabledToForm(normalizeIntegrationEnabledMap(raw));
      }
      resetFormDirtyStateIfClean('vt-integration-form');
      resetFormDirtyStateIfClean('abuse-integration-form');
      resetFormDirtyStateIfClean('urlscan-integration-form');
      resetFormDirtyStateIfClean('otx-integration-form');
      resetFormDirtyStateIfClean('usom-integration-form');
    }
    if (changes[NOTIFY_QUEUED_KEY] && dom.notifyQueued) {
      dom.notifyQueued.checked = changes[NOTIFY_QUEUED_KEY].newValue !== false;
    }
    if (changes.vtBatchUseAbuse && dom.batchUseAbuse) {
      dom.batchUseAbuse.checked = changes.vtBatchUseAbuse.newValue !== false;
    }
    if (changes[NOTIFY_NEWS_KEY] && dom.notifyNews) {
      dom.notifyNews.checked = changes[NOTIFY_NEWS_KEY].newValue !== false;
    }
    if (changes[NOTIFY_CONTEXT_KEY] && dom.notifyContext) {
      dom.notifyContext.checked = changes[NOTIFY_CONTEXT_KEY].newValue !== false;
    }
    if (changes[API_KEY_TTL_DAYS_KEY] && dom.apiKeyTtlDays) {
      dom.apiKeyTtlDays.value = String(
        normalizeApiKeyTtlDays(changes[API_KEY_TTL_DAYS_KEY].newValue),
      );
    }
    if (changes.vtContentIocBadges && dom.contentIocBadges) {
      if (!isFormDirty('page-badges-form')) {
        dom.contentIocBadges.checked = changes.vtContentIocBadges.newValue !== false;
        syncPageIocControlsEnabled(dom.contentIocBadges.checked);
      }
      resetFormDirtyStateIfClean('page-badges-form');
    }
    const scanFullUrlsChange = changes[STORAGE_KEYS.scanFullUrls];
    if (scanFullUrlsChange && dom.scanFullUrls && !isFormDirty('vt-integration-form')) {
      dom.scanFullUrls.checked = scanFullUrlsChange.newValue === true;
    }
    if (
      changes.vtContentIocKinds ||
      changes.vtContentIocDensity ||
      changes.vtContentIocChip
    ) {
      if (!isFormDirty('page-badges-form')) {
        const current = getPageIocAppearancePayload();
        setPageIocAppearanceFromStorage({
          kinds: changes.vtContentIocKinds
            ? changes.vtContentIocKinds.newValue
            : current.vtContentIocKinds,
          density: changes.vtContentIocDensity
            ? changes.vtContentIocDensity.newValue
            : current.vtContentIocDensity,
          chip: changes.vtContentIocChip
            ? changes.vtContentIocChip.newValue
            : current.vtContentIocChip,
        });
      }
      resetFormDirtyStateIfClean('page-badges-form');
    }
    if (
      changes.vtDomainBadgeBlacklist ||
      changes.vtDomainBadgeWhitelist ||
      changes.vtContentIocListMode
    ) {
      if (!isFormDirty('page-badges-form')) {
        const current = getPageIocListPayload();
        setPageIocListsFromStorage({
          mode: changes.vtContentIocListMode
            ? changes.vtContentIocListMode.newValue
            : current.vtContentIocListMode,
          blacklist: changes.vtDomainBadgeBlacklist
            ? changes.vtDomainBadgeBlacklist.newValue
            : current.vtDomainBadgeBlacklist,
          whitelist: changes.vtDomainBadgeWhitelist
            ? changes.vtDomainBadgeWhitelist.newValue
            : current.vtDomainBadgeWhitelist,
        });
      }
      resetFormDirtyStateIfClean('page-badges-form');
    }
    if (changes[COPY_SUMMARY_CONFIG_KEY] || changes[COPY_SUMMARY_FIELDS_KEY]) {
      const cfgChange = changes[COPY_SUMMARY_CONFIG_KEY];
      if (!isFormDirty('copy-summary-form') && cfgChange?.newValue != null) {
        setCopySummaryConfigToForm(
          resolveCopySummaryConfigFromStorage({
            vtCopySummaryConfig: cfgChange.newValue,
            vtCopySummaryFields: changes[COPY_SUMMARY_FIELDS_KEY]?.newValue,
          }),
        );
      }
      resetFormDirtyStateIfClean('copy-summary-form');
    }
    if (changes[SCAN_PRESETS_KEY]) {
      renderPresetInputs(normalizeScanPresetsStorage(changes[SCAN_PRESETS_KEY].newValue));
    }
    const newsSourcePrefsChange = changes[STORAGE_KEYS.newsSourcePrefs];
    if (newsSourcePrefsChange && !isFormDirty('news-sources-form')) {
      applyNewsSourcePrefsFromStorage(newsSourcePrefsChange.newValue);
    }
  });
}

function bindForms(): void {
  dom.uiLang?.addEventListener('change', () => {
    const nextLang = dom.uiLang!.value === 'tr' ? 'tr' : 'en';
    void storageSet({ vtUiLang: nextLang })
      .then(() => {
        setLang(nextLang);
        applyOptionsLang();
        refreshPageIocListsI18n();
        showToast(t('toastSaved'));
      })
      .catch((err) => {
        console.error('[SkuldSight:options:languageSave]', err);
        showToast(chromeErrorMessage(t('toastErrLanguageSave')));
      });
  });

  dom.keyForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = (dom.apiKey?.value || '').trim();
    const submitBtn = dom.keyForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    withFormSubmit(
      'key-form',
      submitBtn,
      async () => {
        const result = await saveApiKeyViaSw('vt', key);
        if (result === 'noop') {
          showToast(t('toastApiKeyUnchanged'), 'warn');
        } else {
          showToast(t('toastApiSaved'));
        }
        if (dom.apiKey) {
          dom.apiKey.value = '';
        }
        void refreshVtIntegrationStatus(key || undefined);
        notifySetupChecklistRefresh();
        await loadStoredApiKeys();
      },
      {
        errToastKey: 'toastErrApiKeySave',
        logTag: 'apiKeySave',
      },
    );
  });

  dom.abuseKeyForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = (dom.abuseApiKey?.value || '').trim();
    const submitBtn = dom.abuseKeyForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    withFormSubmit(
      'abuse-key-form',
      submitBtn,
      async () => {
        const result = await saveApiKeyViaSw('abuse', key);
        if (result === 'noop') {
          showToast(t('toastApiKeyUnchanged'), 'warn');
        } else {
          showToast(t('toastAbuseApiSaved'));
        }
        if (dom.abuseApiKey) {
          dom.abuseApiKey.value = '';
        }
        void refreshAbuseIntegrationStatus(key || undefined);
        notifySetupChecklistRefresh();
        await loadStoredApiKeys();
      },
      {
        errToastKey: 'toastErrAbuseApiKeySave',
        logTag: 'abuseApiKeySave',
      },
    );
  });

  dom.btnTestAbuseApi?.addEventListener('click', () => {
    void testAbuseConnection(String(dom.abuseApiKey?.value || '').trim());
  });

  dom.urlscanKeyForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const key = String(dom.urlscanApiKey?.value || '').trim();
    const submitBtn = dom.urlscanKeyForm?.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement | null;
    withFormSubmit(
      'urlscan-key-form',
      submitBtn,
      async () => {
        const result = await saveApiKeyViaSw('urlscan', key);
        showToast(
          result === 'noop' ? t('toastApiKeyUnchanged') : t('toastUrlscanApiSaved'),
          result === 'noop' ? 'warn' : undefined,
        );
        if (dom.urlscanApiKey) dom.urlscanApiKey.value = '';
        void refreshUrlscanIntegrationStatus(key || undefined);
        await loadStoredApiKeys();
      },
      {
        errToastKey: 'toastErrUrlscanApiKeySave',
        logTag: 'urlscanApiKeySave',
      },
    );
  });

  dom.btnTestUrlscanApi?.addEventListener('click', () => {
    void testUrlscanConnection(String(dom.urlscanApiKey?.value || '').trim());
  });

  dom.btnTestApi?.addEventListener('click', () => {
    void testVtConnection((dom.apiKey?.value || '').trim());
  });

  dom.btnClearVtKey?.addEventListener('click', () => {
    setButtonBusy(dom.btnClearVtKey, true);
    void clearApiKeyViaSw('vt')
      .then(() => {
        if (dom.apiKey) {
          dom.apiKey.value = '';
        }
        resetFormDirtyState('key-form');
        showToast(t('toastApiKeyCleared'));
        void refreshVtIntegrationStatus();
        notifySetupChecklistRefresh();
        return loadStoredApiKeys();
      })
      .catch((err) => {
        console.error('[SkuldSight:options:apiKeyClear]', err);
        showToast(chromeErrorMessage(t('toastErrApiKeySave')));
      })
      .finally(() => setButtonBusy(dom.btnClearVtKey, false));
  });

  dom.btnClearAbuseKey?.addEventListener('click', () => {
    setButtonBusy(dom.btnClearAbuseKey, true);
    void clearApiKeyViaSw('abuse')
      .then(() => {
        if (dom.abuseApiKey) {
          dom.abuseApiKey.value = '';
        }
        resetFormDirtyState('abuse-key-form');
        showToast(t('toastAbuseApiKeyCleared'));
        void refreshAbuseIntegrationStatus();
        notifySetupChecklistRefresh();
        return loadStoredApiKeys();
      })
      .catch((err) => {
        console.error('[SkuldSight:options:abuseApiKeyClear]', err);
        showToast(chromeErrorMessage(t('toastErrAbuseApiKeySave')));
      })
      .finally(() => setButtonBusy(dom.btnClearAbuseKey, false));
  });

  dom.btnClearUrlscanKey?.addEventListener('click', () => {
    setButtonBusy(dom.btnClearUrlscanKey, true);
    void clearApiKeyViaSw('urlscan')
      .then(() => {
        if (dom.urlscanApiKey) dom.urlscanApiKey.value = '';
        resetFormDirtyState('urlscan-key-form');
        showToast(t('toastUrlscanApiKeyCleared'));
        void refreshUrlscanIntegrationStatus();
        return loadStoredApiKeys();
      })
      .catch((error) => {
        console.error('[SkuldSight:options:urlscanApiKeyClear]', error);
        showToast(chromeErrorMessage(t('toastErrUrlscanApiKeySave')));
      })
      .finally(() => setButtonBusy(dom.btnClearUrlscanKey, false));
  });

  dom.vtIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.vtIntegrationForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    withFormSubmit(
      'vt-integration-form',
      submitBtn,
      async () => {
        await enqueueOptionsWrite(async () => {
          const data = await storageGet([INTEGRATION_RATE_LIMITS_KEY]);
          const current =
            (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
            DEFAULT_RATE_LIMITS;
          const limits = mergeIntegrationRateLimits(
            current,
            'vt',
            readRateLimitsForIntegration('vt'),
          );
          const enabledMap = await withUpdatedEnabledFlag('vt', readEnabledFromForm('vt'));
          await storageSet({
            [INTEGRATION_RATE_LIMITS_KEY]: limits,
            [INTEGRATION_ENABLED_KEY]: enabledMap,
            [STORAGE_KEYS.scanFullUrls]: dom.scanFullUrls ? dom.scanFullUrls.checked : false,
          });
          await storageRemove(INTEGRATION_ENABLED_KEY_LEGACY);
        });
      },
      {
        successToastKey: 'toastVtSettingsSaved',
        errToastKey: 'toastErrBehaviorSave',
        logTag: 'vtIntegrationSave',
      },
    );
  });

  dom.abuseIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.abuseIntegrationForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    withFormSubmit(
      'abuse-integration-form',
      submitBtn,
      async () => {
        await enqueueOptionsWrite(async () => {
          const data = await storageGet([INTEGRATION_RATE_LIMITS_KEY]);
          const current =
            (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
            DEFAULT_RATE_LIMITS;
          const limits = mergeIntegrationRateLimits(
            current,
            'abuse',
            readRateLimitsForIntegration('abuse'),
          );
          const enabledMap = await withUpdatedEnabledFlag('abuse', readEnabledFromForm('abuse'));
          await storageSet({
            [INTEGRATION_RATE_LIMITS_KEY]: limits,
            [INTEGRATION_ENABLED_KEY]: enabledMap,
            vtBatchUseAbuse: dom.batchUseAbuse ? dom.batchUseAbuse.checked : true,
          });
          await storageRemove(INTEGRATION_ENABLED_KEY_LEGACY);
        });
      },
      {
        successToastKey: 'toastAbuseSettingsSaved',
        errToastKey: 'toastErrBehaviorSave',
        logTag: 'abuseIntegrationSave',
      },
    );
  });

  dom.urlscanIntegrationForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const submitBtn = dom.urlscanIntegrationForm?.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement | null;
    withFormSubmit(
      'urlscan-integration-form',
      submitBtn,
      async () => {
        await enqueueOptionsWrite(async () => {
          const data = await storageGet([INTEGRATION_RATE_LIMITS_KEY]);
          const current =
            (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
            DEFAULT_RATE_LIMITS;
          const limits = mergeIntegrationRateLimits(
            current,
            'urlscan',
            readRateLimitsForIntegration('urlscan'),
          );
          const enabledMap = await withUpdatedEnabledFlag(
            'urlscan',
            readEnabledFromForm('urlscan'),
          );
          await storageSet({
            [INTEGRATION_RATE_LIMITS_KEY]: limits,
            [INTEGRATION_ENABLED_KEY]: enabledMap,
          });
          await storageRemove(INTEGRATION_ENABLED_KEY_LEGACY);
        });
      },
      {
        successToastKey: 'toastUrlscanSettingsSaved',
        errToastKey: 'toastErrBehaviorSave',
        logTag: 'urlscanIntegrationSave',
      },
    );
  });

  dom.usomIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.usomIntegrationForm?.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement | null;
    withFormSubmit(
      'usom-integration-form',
      submitBtn,
      async () => {
        await enqueueOptionsWrite(async () => {
          const data = await storageGet([INTEGRATION_RATE_LIMITS_KEY]);
          const current =
            (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
            DEFAULT_RATE_LIMITS;
          const limits = mergeIntegrationRateLimits(
            current,
            'usom',
            readRateLimitsForIntegration('usom'),
          );
          const enabledMap = await withUpdatedEnabledFlag('usom', readEnabledFromForm('usom'));
          await storageSet({
            [INTEGRATION_RATE_LIMITS_KEY]: limits,
            [INTEGRATION_ENABLED_KEY]: enabledMap,
          });
          await storageRemove(INTEGRATION_ENABLED_KEY_LEGACY);
          notifySetupChecklistRefresh();
        });
      },
      {
        successToastKey: 'toastUsomSettingsSaved',
        errToastKey: 'toastErrBehaviorSave',
        logTag: 'usomIntegrationSave',
      },
    );
  });

  dom.generalForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.generalForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    withFormSubmit(
      'general-form',
      submitBtn,
      async () => {
        await storageSet({
          [NOTIFY_QUEUED_KEY]: !!dom.notifyQueued?.checked,
          [NOTIFY_NEWS_KEY]: !!dom.notifyNews?.checked,
          [NOTIFY_CONTEXT_KEY]: !!dom.notifyContext?.checked,
          [API_KEY_TTL_DAYS_KEY]: normalizeApiKeyTtlDays(dom.apiKeyTtlDays?.value),
        });
        await Promise.all([
          refreshVtIntegrationStatus(),
          refreshAbuseIntegrationStatus(),
          refreshUrlscanIntegrationStatus(),
        ]);
      },
      {
        successToastKey: 'toastBehaviorSaved',
        errToastKey: 'toastErrBehaviorSave',
        logTag: 'generalFormSave',
      },
    );
  });

  dom.pageBadgesForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!hasAnyPageIocKindEnabled()) {
      showToast(t('toastPageIocKindsEmpty'), 'warn');
      notifyFormSaveFailed('page-badges-form');
      return;
    }
    const listPayload = getPageIocListPayload();
    if (
      listPayload.vtContentIocListMode === 'whitelist' &&
      !String(listPayload.vtDomainBadgeWhitelist || '').trim()
    ) {
      showToast(t('toastPageIocWhitelistEmpty'), 'warn');
      notifyFormSaveFailed('page-badges-form');
      return;
    }
    const submitBtn = dom.pageBadgesForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    withFormSubmit(
      'page-badges-form',
      submitBtn,
      async () => {
        await storageSet({
          vtContentIocBadges: dom.contentIocBadges ? dom.contentIocBadges.checked : true,
          ...listPayload,
          ...getPageIocAppearancePayload(),
        });
      },
      {
        successToastKey: 'toastPageBadgesSaved',
        errToastKey: 'toastErrPageBadgesSave',
        logTag: 'pageBadgesSave',
      },
    );
  });

  dom.contentIocBadges?.addEventListener('change', () => {
    syncPageIocControlsEnabled(!!dom.contentIocBadges?.checked);
  });
  syncPageIocControlsEnabled(dom.contentIocBadges ? dom.contentIocBadges.checked : true);
  syncPageIocRequirementCallout();

  dom.copySummaryForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.copySummaryForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    withFormSubmit(
      'copy-summary-form',
      submitBtn,
      async () => {
        const nextConfig = readCopySummaryConfigFromForm();
        await storageSet({ [COPY_SUMMARY_CONFIG_KEY]: nextConfig });
        const existing = await storageGet([COPY_SUMMARY_FIELDS_KEY]);
        if (existing[COPY_SUMMARY_FIELDS_KEY] != null) {
          await storageRemove(COPY_SUMMARY_FIELDS_KEY);
        }
        setCopySummaryConfigToForm(nextConfig);
      },
      {
        successToastKey: 'toastSaved',
        errToastKey: 'toastErrCopySummarySave',
        logTag: 'copySummarySave',
      },
    );
  });

  dom.btnCopySummaryTemplateReset?.addEventListener('click', () => {
    resetActiveCopySummaryProfile();
  });
  dom.btnCopyProfileTriage?.addEventListener('click', () => setEditingCopySummaryProfile('triage'));
  dom.btnCopyProfileReport?.addEventListener('click', () => setEditingCopySummaryProfile('report'));
  document.getElementById('copy-summary-preview-kind')?.addEventListener('change', () => {
    refreshCopySummaryPreview();
  });

  dom.btnResetVtPresets?.addEventListener('click', () => {
    resetVtScanPresetsToDefaults();
  });

  dom.btnResetAbusePresets?.addEventListener('click', () => {
    resetAbuseScanPresetsToDefaults();
  });

  const savePresets = (form: HTMLFormElement | null, toastKey: string): void => {
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const map = normalizeScanPresetsMap(readPresetInputs());
      const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement | null;
      withFormSubmit(form.id, submitBtn, async () => {
        await storageSet({ [SCAN_PRESETS_KEY]: storagePayloadFromPresets(map) });
      }, {
        successToastKey: toastKey,
        errToastKey: 'toastErrPresetSave',
        logTag: 'presetSave',
      });
    });
  };

  savePresets(dom.vtPresetsForm, 'toastVtPresetsSaved');
  savePresets(dom.abusePresetsForm, 'toastAbusePresetsSaved');

  dom.btnClearHistory?.addEventListener('click', () => {
    void showConfirm({
      title: t('optConfirmClearHistoryTitle'),
      body: t('optConfirmClearHistory'),
      confirmLabel: t('optClearHistory'),
      danger: true,
    }).then((ok) => {
      if (!ok) {
        return;
      }
      setButtonBusy(dom.btnClearHistory, true);
      void sendMessage('CLEAR_HISTORY_SECTION', { section: 'general' })
        .then(() => {
          showToast(t('toastHistoryCleared'));
          void refreshDataPanelCounts();
        })
        .catch((err) => {
          console.error('[SkuldSight:options:clearHistory]', err);
          showToast(chromeErrorMessage(t('toastErrHistoryClear')));
        })
        .finally(() => setButtonBusy(dom.btnClearHistory, false));
    });
  });

  dom.btnClearBatch?.addEventListener('click', () => {
    void showConfirm({
      title: t('optConfirmClearBatchTitle'),
      body: t('optConfirmClearBatch'),
      confirmLabel: t('optClearBatch'),
      danger: true,
    }).then((ok) => {
      if (!ok) {
        return;
      }
      setButtonBusy(dom.btnClearBatch, true);
      void sendMessage('CLEAR_HISTORY_SECTION', { section: 'batch' })
        .then(() => {
          showToast(t('toastBatchCleared'));
          void refreshDataPanelCounts();
        })
        .catch((err) => {
          console.error('[SkuldSight:options:clearHistory]', err);
          showToast(chromeErrorMessage(t('toastErrBatchClear')));
        })
        .finally(() => setButtonBusy(dom.btnClearBatch, false));
    });
  });
}

/** Tüm options form/storage dinleyicilerini kaydeder. */
export function bindAllOptionsListeners(): void {
  bindAbusechOptions();
  bindOtxOptions();
  bindRateLimitSliders();
  bindPresetMatrixLiveUpdate();
  bindAbusePresetListeners();
  wirePresetRelDependencies();
  bindForms();
  bindStorageListener();
}
