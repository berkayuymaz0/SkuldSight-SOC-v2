// Options sayfası — form olayları, storage dinleyicisi ve preset canlı güncelleme.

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
  defaultCopySummaryFields,
  normalizeCopySummaryFields,
} from '@/shared/copy-summary';
import {
  normalizeScanPresetsMap,
  storagePayloadFromPresets,
} from '@/shared/presets';
import { STORAGE_KEYS } from '@/shared/core';
import { isHeimdallEnabled } from '@/shared/heimdall';
import { sendMessage } from '@/messaging/protocol';

import { refreshAnalytics, renderAnalytics } from './analytics';
import { showConfirm } from './confirm-dialog';
import { resetFormDirtyState } from './form-dirty';
import {
  refreshAbuseIntegrationStatus,
  refreshVtIntegrationStatus,
} from './integration-status';
import { notifySetupChecklistRefresh } from './onboarding';
import { applyNewsSourcePrefsFromStorage } from './news-sources';
import {
  ANALYTICS_KEY,
  COPY_SUMMARY_FIELDS_KEY,
  SCAN_PRESETS_KEY,
  dom,
  presetInputs,
  state,
  type PresetName,
} from './state';
import {
  applyCopySummaryPreset,
  applyOptionsLang,
  applyOptionsTheme,
  chromeErrorMessage,
  normalizeScanPresetsStorage,
  readCopySummaryFieldsFromForm,
  readPresetInputs,
  renderPresetInputs,
  renderPresetMatrix,
  resetAbuseScanPresetsToDefaults,
  resetVtScanPresetsToDefaults,
  setButtonBusy,
  setCopySummaryFieldsToForm,
  setIntegrationRateLimitsToForm,
  setLang,
  showToast,
  storageGet,
  storageSet,
  syncUiModeInputs,
  t,
  testAbuseConnection,
  testVtConnection,
  updateRateLimitLabel,
  mergeVtRateLimits,
  mergeAbuseRateLimits,
  readVtRateLimitsFromForm,
  readAbuseRateLimitsFromForm,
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
  dom.rateVtInterval?.addEventListener('input', () => updateRateLimitLabel('vt'));
  dom.rateAbuseInterval?.addEventListener('input', () => updateRateLimitLabel('abuse'));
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
    const heimdallEnabledChange = changes[STORAGE_KEYS.heimdallEnabled];
    if (heimdallEnabledChange && dom.heimdallEnabled) {
      dom.heimdallEnabled.checked = isHeimdallEnabled(heimdallEnabledChange.newValue);
      resetFormDirtyState('heimdall-form');
    }
    if (changes[COPY_SUMMARY_FIELDS_KEY]) {
      setCopySummaryFieldsToForm(changes[COPY_SUMMARY_FIELDS_KEY].newValue);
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
      .catch(() => {
        showToast(chromeErrorMessage(t('toastErrLanguageSave')));
      });
  });

  dom.keyForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = (dom.apiKey?.value || '').trim();
    const submitBtn = dom.keyForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageSet({
      [VT_API_KEY]: key,
      [VT_API_KEY_SAVED_AT]: key ? Date.now() : 0,
    })
      .then(() => {
        showToast(t('toastApiSaved'));
        resetFormDirtyState('key-form');
        void refreshVtIntegrationStatus(key);
        notifySetupChecklistRefresh();
      })
      .catch(() => showToast(chromeErrorMessage(t('toastErrApiKeySave'))))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.abuseKeyForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = (dom.abuseApiKey?.value || '').trim();
    const submitBtn = dom.abuseKeyForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageSet({
      [ABUSE_API_KEY]: key,
      [ABUSE_API_KEY_SAVED_AT]: key ? Date.now() : 0,
    })
      .then(() => {
        showToast(t('toastAbuseApiSaved'));
        resetFormDirtyState('abuse-key-form');
        void refreshAbuseIntegrationStatus(key);
        notifySetupChecklistRefresh();
      })
      .catch(() => showToast(chromeErrorMessage(t('toastErrAbuseApiKeySave'))))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.btnTestAbuseApi?.addEventListener('click', () => {
    void testAbuseConnection(String(dom.abuseApiKey?.value || '').trim());
  });

  dom.btnTestApi?.addEventListener('click', () => {
    void testVtConnection((dom.apiKey?.value || '').trim());
  });

  dom.vtIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.vtIntegrationForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageGet([INTEGRATION_RATE_LIMITS_KEY])
      .then((data) => {
        const current =
          (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
          DEFAULT_RATE_LIMITS;
        const limits = mergeVtRateLimits(current, readVtRateLimitsFromForm());
        return storageSet({
          [INTEGRATION_RATE_LIMITS_KEY]: limits,
          [STORAGE_KEYS.scanFullUrls]: dom.scanFullUrls ? dom.scanFullUrls.checked : false,
        });
      })
      .then(() => {
        showToast(t('toastVtSettingsSaved'));
        resetFormDirtyState('vt-integration-form');
      })
      .catch(() => showToast(chromeErrorMessage(t('toastErrBehaviorSave'))))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.abuseIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.abuseIntegrationForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageGet([INTEGRATION_RATE_LIMITS_KEY])
      .then((data) => {
        const current =
          (data[INTEGRATION_RATE_LIMITS_KEY] as typeof DEFAULT_RATE_LIMITS | undefined) ??
          DEFAULT_RATE_LIMITS;
        const limits = mergeAbuseRateLimits(current, readAbuseRateLimitsFromForm());
        return storageSet({
          [INTEGRATION_RATE_LIMITS_KEY]: limits,
          vtBatchUseAbuse: dom.batchUseAbuse ? dom.batchUseAbuse.checked : true,
        });
      })
      .then(() => {
        showToast(t('toastAbuseSettingsSaved'));
        resetFormDirtyState('abuse-integration-form');
      })
      .catch(() => showToast(chromeErrorMessage(t('toastErrBehaviorSave'))))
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
      .catch(() => showToast(chromeErrorMessage(t('toastErrBehaviorSave'))))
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
      .catch(() => showToast(chromeErrorMessage(t('toastErrPageBadgesSave')), 'error'))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.contentIocBadges?.addEventListener('change', () => {
    syncPageIocControlsEnabled(!!dom.contentIocBadges?.checked);
  });
  syncPageIocControlsEnabled(dom.contentIocBadges ? dom.contentIocBadges.checked : true);
  syncPageIocRequirementCallout();

  dom.heimdallForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.heimdallForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageSet({
      [STORAGE_KEYS.heimdallEnabled]: !!dom.heimdallEnabled?.checked,
    })
      .then(() => {
        void sendMessage('CLEAR_SCAN_CACHE');
        showToast(t('toastHeimdallSaved'));
        resetFormDirtyState('heimdall-form');
      })
      .catch(() => showToast(chromeErrorMessage(t('toastErrHeimdallSave'))))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.copySummaryForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.copySummaryForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    const nextConfig = normalizeCopySummaryFields(readCopySummaryFieldsFromForm());
    setButtonBusy(submitBtn, true);
    void storageSet({ [COPY_SUMMARY_FIELDS_KEY]: nextConfig })
      .then(() => {
        setCopySummaryFieldsToForm(nextConfig);
        showToast(t('toastSaved'));
        resetFormDirtyState('copy-summary-form');
      })
      .catch(() => showToast(chromeErrorMessage(t('toastErrCopySummarySave'))))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.btnCopySummaryTemplateReset?.addEventListener('click', () => {
    setCopySummaryFieldsToForm(defaultCopySummaryFields());
  });
  dom.btnCopyPresetMinimal?.addEventListener('click', () => applyCopySummaryPreset('minimal'));
  dom.btnCopyPresetAnalyst?.addEventListener('click', () => applyCopySummaryPreset('analyst'));
  dom.btnCopyPresetFull?.addEventListener('click', () => applyCopySummaryPreset('full'));

  dom.copyMatrixToggles.forEach((btn) => {
    btn.addEventListener('click', () => {
      const isOn = btn.getAttribute('aria-pressed') === 'true';
      btn.setAttribute('aria-pressed', isOn ? 'false' : 'true');
    });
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
      setButtonBusy(submitBtn, true);
      void storageSet({ [SCAN_PRESETS_KEY]: storagePayloadFromPresets(map) })
        .then(() => {
          showToast(t(toastKey));
          resetFormDirtyState(form?.id ?? '');
        })
        .catch(() => showToast(chromeErrorMessage(t('toastErrPresetSave'))))
        .finally(() => setButtonBusy(submitBtn, false));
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
      void storageSet({ vtRecentHistory: [] })
        .then(() => showToast(t('toastHistoryCleared')))
        .catch(() => showToast(chromeErrorMessage(t('toastErrHistoryClear'))))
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
      void storageGet(['vtRecentHistory'])
        .then((data) => {
          const list = Array.isArray(data.vtRecentHistory) ? data.vtRecentHistory : [];
          const filtered = list.filter((it) => !(it && (it as { type?: string }).type === 'batch-summary'));
          return storageSet({ vtBatchHistory: [], vtRecentHistory: filtered });
        })
        .then(() => showToast(t('toastBatchCleared')))
        .catch(() => showToast(chromeErrorMessage(t('toastErrBatchClear'))))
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
