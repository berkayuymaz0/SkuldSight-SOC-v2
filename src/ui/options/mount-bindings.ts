// Options sayfası — form olayları, storage dinleyicisi ve preset canlı güncelleme.

import { sendMessage } from '@/messaging/protocol';
import {
  INTEGRATION_CATALOG,
  INTEGRATION_ENABLED_KEY,
  normalizeIntegrationEnabledMap,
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
import {
  normalizeScanPresetsMap,
  storagePayloadFromPresets,
} from '@/shared/presets';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary';
import { STORAGE_KEYS } from '@/shared/core';

import { refreshAnalytics, renderAnalytics } from './analytics';
import { showConfirm } from './confirm-dialog';
import { notifyFormSaveFailed, resetFormDirtyState, withFormSubmit } from './form-dirty';
import {
  refreshAbuseIntegrationStatus,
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
  ANALYTICS_KEY,
  COPY_SUMMARY_CONFIG_KEY,
  COPY_SUMMARY_FIELDS_KEY,
  SCAN_PRESETS_KEY,
  dom,
  presetInputs,
  state,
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

function scheduleAnalyticsRefresh(force?: boolean): void {
  if (state.analyticsQueued && force !== true) {
    return;
  }
  state.analyticsQueued = true;
  if (state.analyticsRafId) {
    window.cancelAnimationFrame(state.analyticsRafId);
    state.analyticsRafId = 0;
  }
  state.analyticsRafId = window.requestAnimationFrame(() => {
    state.analyticsRafId = 0;
    state.analyticsQueued = false;
    refreshAnalytics(force === true);
  });
}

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
      scheduleAnalyticsRefresh(true);
    }
    if (
      changes[VT_API_KEY] ||
      changes[VT_API_KEY_SAVED_AT] ||
      changes[ABUSE_API_KEY] ||
      changes[ABUSE_API_KEY_SAVED_AT]
    ) {
      void loadStoredApiKeys({ preserveDraft: true });
      void refreshVtIntegrationStatus();
      void refreshAbuseIntegrationStatus();
      notifySetupChecklistRefresh();
    }
    if (changes.vtPopupTheme) {
      applyOptionsTheme(changes.vtPopupTheme.newValue === 'light' ? 'light' : 'dark');
      if (state.lastAnalyticsSnapshot) {
        renderAnalytics(
          state.lastAnalyticsSnapshot.analytics,
          state.lastAnalyticsSnapshot.batches,
          true,
        );
      } else {
        scheduleAnalyticsRefresh(true);
      }
    }
    if (changes[STORAGE_KEYS.uiMode]) {
      syncUiModeInputs(changes[STORAGE_KEYS.uiMode]?.newValue === 'sidepanel' ? 'sidepanel' : 'popup');
    }
    if (changes[INTEGRATION_RATE_LIMITS_KEY]) {
      const raw = changes[INTEGRATION_RATE_LIMITS_KEY]?.newValue as
        | typeof DEFAULT_RATE_LIMITS
        | undefined;
      if (raw) {
        setIntegrationRateLimitsToForm(raw);
      }
    }
    if (changes[INTEGRATION_ENABLED_KEY] || changes.vtIntegrationEnabled) {
      const raw =
        changes[INTEGRATION_ENABLED_KEY]?.newValue ?? changes.vtIntegrationEnabled?.newValue;
      setIntegrationEnabledToForm(normalizeIntegrationEnabledMap(raw));
      resetFormDirtyState('vt-integration-form');
      resetFormDirtyState('abuse-integration-form');
      resetFormDirtyState('usom-integration-form');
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
    if (changes.vtContentIocBadges && dom.contentIocBadges) {
      dom.contentIocBadges.checked = changes.vtContentIocBadges.newValue !== false;
      syncPageIocControlsEnabled(dom.contentIocBadges.checked);
      resetFormDirtyState('page-badges-form');
    }
    const scanFullUrlsChange = changes[STORAGE_KEYS.scanFullUrls];
    if (scanFullUrlsChange && dom.scanFullUrls) {
      dom.scanFullUrls.checked = scanFullUrlsChange.newValue === true;
    }
    if (
      changes.vtContentIocKinds ||
      changes.vtContentIocDensity ||
      changes.vtContentIocChip
    ) {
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
      resetFormDirtyState('page-badges-form');
    }
    if (
      changes.vtDomainBadgeBlacklist ||
      changes.vtDomainBadgeWhitelist ||
      changes.vtContentIocListMode
    ) {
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
      resetFormDirtyState('page-badges-form');
    }
    if (changes[COPY_SUMMARY_CONFIG_KEY] || changes[COPY_SUMMARY_FIELDS_KEY]) {
      void storageGet([COPY_SUMMARY_CONFIG_KEY, COPY_SUMMARY_FIELDS_KEY]).then((data) => {
        setCopySummaryConfigToForm(resolveCopySummaryConfigFromStorage(data as Record<string, unknown>));
        resetFormDirtyState('copy-summary-form');
      });
    }
    if (changes[SCAN_PRESETS_KEY]) {
      renderPresetInputs(normalizeScanPresetsStorage(changes[SCAN_PRESETS_KEY].newValue));
    }
    const newsSourcePrefsChange = changes[STORAGE_KEYS.newsSourcePrefs];
    if (newsSourcePrefsChange) {
      applyNewsSourcePrefsFromStorage(newsSourcePrefsChange.newValue);
    }
    if (changes[ANALYTICS_KEY] || changes.vtBatchHistory) {
      scheduleAnalyticsRefresh(false);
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
        scheduleAnalyticsRefresh(true);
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
    setButtonBusy(submitBtn, true);
    void saveApiKeyViaSw('vt', key)
      .then((result) => {
        if (result === 'noop') {
          showToast(t('toastApiKeyUnchanged'), 'warn');
        } else {
          showToast(t('toastApiSaved'));
        }
        resetFormDirtyState('key-form');
        if (dom.apiKey) {
          dom.apiKey.value = '';
        }
        void refreshVtIntegrationStatus(key || undefined);
        notifySetupChecklistRefresh();
        return loadStoredApiKeys();
      })
      .catch((err) => {
        console.error('[SkuldSight:options:apiKeySave]', err);
        notifyFormSaveFailed('key-form');
        showToast(chromeErrorMessage(t('toastErrApiKeySave')));
      })
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.abuseKeyForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = (dom.abuseApiKey?.value || '').trim();
    const submitBtn = dom.abuseKeyForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void saveApiKeyViaSw('abuse', key)
      .then((result) => {
        if (result === 'noop') {
          showToast(t('toastApiKeyUnchanged'), 'warn');
        } else {
          showToast(t('toastAbuseApiSaved'));
        }
        resetFormDirtyState('abuse-key-form');
        if (dom.abuseApiKey) {
          dom.abuseApiKey.value = '';
        }
        void refreshAbuseIntegrationStatus(key || undefined);
        notifySetupChecklistRefresh();
        return loadStoredApiKeys();
      })
      .catch((err) => {
        console.error('[SkuldSight:options:abuseApiKeySave]', err);
        notifyFormSaveFailed('abuse-key-form');
        showToast(chromeErrorMessage(t('toastErrAbuseApiKeySave')));
      })
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.btnTestAbuseApi?.addEventListener('click', () => {
    void testAbuseConnection(String(dom.abuseApiKey?.value || '').trim());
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

  dom.vtIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.vtIntegrationForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageGet([INTEGRATION_RATE_LIMITS_KEY])
      .then(async (data) => {
        const current =
          (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
          DEFAULT_RATE_LIMITS;
        const limits = mergeIntegrationRateLimits(
          current,
          'vt',
          readRateLimitsForIntegration('vt'),
        );
        const enabledMap = await withUpdatedEnabledFlag('vt', readEnabledFromForm('vt'));
        return storageSet({
          [INTEGRATION_RATE_LIMITS_KEY]: limits,
          [INTEGRATION_ENABLED_KEY]: enabledMap,
          [STORAGE_KEYS.scanFullUrls]: dom.scanFullUrls ? dom.scanFullUrls.checked : false,
        });
      })
      .then(() => {
        showToast(t('toastVtSettingsSaved'));
        resetFormDirtyState('vt-integration-form');
      })
      .catch((err) => {
        console.error('[SkuldSight:options:vtIntegrationSave]', err);
        notifyFormSaveFailed('vt-integration-form');
        showToast(chromeErrorMessage(t('toastErrBehaviorSave')));
      })
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.abuseIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.abuseIntegrationForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageGet([INTEGRATION_RATE_LIMITS_KEY])
      .then(async (data) => {
        const current =
          (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
          DEFAULT_RATE_LIMITS;
        const limits = mergeIntegrationRateLimits(
          current,
          'abuse',
          readRateLimitsForIntegration('abuse'),
        );
        const enabledMap = await withUpdatedEnabledFlag('abuse', readEnabledFromForm('abuse'));
        return storageSet({
          [INTEGRATION_RATE_LIMITS_KEY]: limits,
          [INTEGRATION_ENABLED_KEY]: enabledMap,
          vtBatchUseAbuse: dom.batchUseAbuse ? dom.batchUseAbuse.checked : true,
        });
      })
      .then(() => {
        showToast(t('toastAbuseSettingsSaved'));
        resetFormDirtyState('abuse-integration-form');
      })
      .catch((err) => {
        console.error('[SkuldSight:options:abuseIntegrationSave]', err);
        notifyFormSaveFailed('abuse-integration-form');
        showToast(chromeErrorMessage(t('toastErrBehaviorSave')));
      })
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.usomIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.usomIntegrationForm?.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageGet([INTEGRATION_RATE_LIMITS_KEY])
      .then(async (data) => {
        const current =
          (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
          DEFAULT_RATE_LIMITS;
        const limits = mergeIntegrationRateLimits(
          current,
          'usom',
          readRateLimitsForIntegration('usom'),
        );
        const enabledMap = await withUpdatedEnabledFlag('usom', readEnabledFromForm('usom'));
        return storageSet({
          [INTEGRATION_RATE_LIMITS_KEY]: limits,
          [INTEGRATION_ENABLED_KEY]: enabledMap,
        });
      })
      .then(() => {
        showToast(t('toastUsomSettingsSaved'));
        resetFormDirtyState('usom-integration-form');
      })
      .catch((err) => {
        console.error('[SkuldSight:options:usomIntegrationSave]', err);
        notifyFormSaveFailed('usom-integration-form');
        showToast(chromeErrorMessage(t('toastErrBehaviorSave')));
      })
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.generalForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.generalForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageSet({
      [NOTIFY_QUEUED_KEY]: !!dom.notifyQueued?.checked,
      [NOTIFY_NEWS_KEY]: !!dom.notifyNews?.checked,
      [NOTIFY_CONTEXT_KEY]: !!dom.notifyContext?.checked,
    })
      .then(() => {
        showToast(t('toastBehaviorSaved'));
        resetFormDirtyState('general-form');
      })
      .catch((err) => {
        console.error('[SkuldSight:options:generalFormSave]', err);
        notifyFormSaveFailed('general-form');
        showToast(chromeErrorMessage(t('toastErrBehaviorSave')));
      })
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.pageBadgesForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!hasAnyPageIocKindEnabled()) {
      showToast(t('toastPageIocKindsEmpty'), 'warn');
      return;
    }
    const listPayload = getPageIocListPayload();
    if (
      listPayload.vtContentIocListMode === 'whitelist' &&
      !String(listPayload.vtDomainBadgeWhitelist || '').trim()
    ) {
      showToast(t('toastPageIocWhitelistEmpty'), 'warn');
      return;
    }
    const submitBtn = dom.pageBadgesForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageSet({
      vtContentIocBadges: dom.contentIocBadges ? dom.contentIocBadges.checked : true,
      ...listPayload,
      ...getPageIocAppearancePayload(),
    })
      .then(() => {
        showToast(t('toastPageBadgesSaved'));
        resetFormDirtyState('page-badges-form');
      })
      .catch((err) => {
        console.error('[SkuldSight:options:pageBadgesSave]', err);
        notifyFormSaveFailed('page-badges-form');
        showToast(chromeErrorMessage(t('toastErrPageBadgesSave')), 'error');
      })
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.contentIocBadges?.addEventListener('change', () => {
    syncPageIocControlsEnabled(!!dom.contentIocBadges?.checked);
  });
  syncPageIocControlsEnabled(dom.contentIocBadges ? dom.contentIocBadges.checked : true);
  syncPageIocRequirementCallout();

  dom.copySummaryForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.copySummaryForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    const nextConfig = readCopySummaryConfigFromForm();
    setButtonBusy(submitBtn, true);
    void storageSet({ [COPY_SUMMARY_CONFIG_KEY]: nextConfig })
      .then(() => {
        setCopySummaryConfigToForm(nextConfig);
        showToast(t('toastSaved'));
        resetFormDirtyState('copy-summary-form');
      })
      .catch((err) => {
        console.error('[SkuldSight:options:copySummarySave]', err);
        notifyFormSaveFailed('copy-summary-form');
        showToast(chromeErrorMessage(t('toastErrCopySummarySave')));
      })
      .finally(() => setButtonBusy(submitBtn, false));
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
        .then(() => showToast(t('toastHistoryCleared')))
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
        .then(() => showToast(t('toastBatchCleared')))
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
  bindRateLimitSliders();
  bindPresetMatrixLiveUpdate();
  bindAbusePresetListeners();
  wirePresetRelDependencies();
  bindForms();
  bindStorageListener();
}
