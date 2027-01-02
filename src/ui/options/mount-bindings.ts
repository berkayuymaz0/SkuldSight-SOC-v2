// Options sayfası — form olayları, storage dinleyicisi ve preset canlı güncelleme.

import { resolveUiLang } from '@/i18n';
import { sendMessage } from '@/messaging/protocol';
import { bindAbusechOptions, areAbusechFormsClean, loadAbusechApiKeys } from './integrations/abusech';
import { areKeylessFormsClean, bindKeylessOptions, resetKeylessFormsIfClean } from './integrations/keyless';
import { bindOtxOptions, loadOtxApiKey } from './integrations/otx';
import {
  INTEGRATION_CATALOG,
  INTEGRATION_ENABLED_KEY,
  normalizeIntegrationEnabledMap,
} from '@/shared/integrations/catalog';
import { DEFAULT_RATE_LIMITS, INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import {
  ABUSE_API_KEY_SAVED_AT,
  API_KEY_TTL_DAYS_KEY,
  NOTIFY_CONTEXT_KEY,
  NOTIFY_NEWS_KEY,
  NOTIFY_QUEUED_KEY,
  STORAGE_KEYS,
  VT_API_KEY_SAVED_AT,
  URLSCAN_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
import {
  storagePayloadFromPresets,
} from '@/shared/presets';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary';
import { normalizeApiKeyTtlDays } from '@/shared/core';
import { isVtUsername } from '@/shared/vt-username';

import { confirmKeyRemoval, showConfirm } from './confirm-dialog';
import { refreshDataPanelCounts } from './data-panel';
import {
  FORM_REVERTED_EVENT,
  isFormDirty,
  notifyFormSaveFailed,
  resetFormDirtyState,
  resetFormDirtyStateIfClean,
  withFormSubmit,
} from './form-dirty';
import type { PresetScope } from './settings/presets';
import { storageRemove } from '@/shared/storage-gateway';
import {
  forgetDraftTestResult,
  refreshAllIntegrationStatuses,
  refreshVtIntegrationStatus,
  repaintIntegrationStatuses,
} from './integration-status';
import {
  setIntegrationEnabledToForm,
} from './integrations';
import { notifySetupChecklistRefresh } from './onboarding';
import { keysLostBy, paintKeyExpiries, paintSourceStates } from './source-state';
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
  revertPresetInputs,
  updateAllRateLimitLabels,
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
  saveIntegrationForm,
  commitPendingPageRule,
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
  const map = readPresetInputs();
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

function bindFormReverted(): void {
  document.addEventListener(FORM_REVERTED_EVENT, (e) => {
    const id = (e.target as HTMLElement | null)?.id;
    if (id === 'vt-presets-form' || id === 'abuse-presets-form') {
      revertPresetInputs(id === 'vt-presets-form' ? 'vt' : 'abuse');
    }
    if (id === 'page-badges-form') {
      syncPageIocControlsEnabled(!!dom.contentIocBadges?.checked);
    }
    if (id === 'key-form') forgetDraftTestResult('vt');
    if (id === 'abuse-key-form') forgetDraftTestResult('abuse');
    if (id === 'urlscan-key-form') forgetDraftTestResult('urlscan');
    updateAllRateLimitLabels();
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

const refreshKeyExpiries = (): Promise<void> =>
  paintKeyExpiries().catch((err) =>
    console.error('[SkuldSight:options:keyExpiry]', err instanceof Error ? err.name : 'Error'));

let vaultRefreshTimer: number | undefined;

/** One key save raises several storage events; one refresh (and one VirusTotal test) is enough. */
function scheduleVaultRefresh(): void {
  window.clearTimeout(vaultRefreshTimer);
  vaultRefreshTimer = window.setTimeout(() => {
    void loadStoredApiKeys({ preserveDraft: true }).catch((err) =>
      console.error('[SkuldSight:options:keyPresence]', err instanceof Error ? err.name : 'Error'),
    );
    void refreshAllIntegrationStatuses();
    void refreshKeyExpiries();
    notifySetupChecklistRefresh();
  }, 120);
}

function bindStorageListener(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') {
      return;
    }
    if (changes.vtUiLang) {
      const nextLang = resolveUiLang(changes.vtUiLang.newValue);
      setLang(nextLang);
      if (dom.uiLang) {
        dom.uiLang.value = nextLang;
      }
      applyOptionsLang();
      repaintIntegrationStatuses();
      refreshPageIocListsI18n();
    }
    // Presence/TTL/epoch only — never read raw API key newValue (ADR-012).
    if (
      changes[VT_API_KEY_SAVED_AT] ||
      changes[ABUSE_API_KEY_SAVED_AT] ||
      changes[URLSCAN_API_KEY_SAVED_AT] ||
      changes[STORAGE_KEYS.vaultEpoch]
    ) {
      scheduleVaultRefresh();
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
        areAbusechFormsClean() && areKeylessFormsClean() && !isFormDirty('vt-integration-form') &&
        !isFormDirty('abuse-integration-form') &&
        !isFormDirty('urlscan-integration-form') && !isFormDirty('otx-integration-form') &&
        !isFormDirty('usom-integration-form')
      ) {
        setIntegrationRateLimitsToForm(raw);
      }
    }
    if (changes[INTEGRATION_ENABLED_KEY] || changes.vtIntegrationEnabled) {
      void paintSourceStates();
      notifySetupChecklistRefresh();
      if (
        areAbusechFormsClean() && areKeylessFormsClean() && !isFormDirty('vt-integration-form') &&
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
      resetKeylessFormsIfClean();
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
      void loadOtxApiKey(true);
      void loadAbusechApiKeys(true);
      void refreshKeyExpiries();
    }
    if (changes.vtContentIocBadges && dom.contentIocBadges) {
      if (!isFormDirty('page-badges-form')) {
        dom.contentIocBadges.checked = changes.vtContentIocBadges.newValue === true;
        syncPageIocControlsEnabled(dom.contentIocBadges.checked);
      }
      resetFormDirtyStateIfClean('page-badges-form');
    }
    const scanFullUrlsChange = changes[STORAGE_KEYS.scanFullUrls];
    if (scanFullUrlsChange && dom.scanFullUrls && !isFormDirty('vt-integration-form')) {
      dom.scanFullUrls.checked = scanFullUrlsChange.newValue === true;
    }
    const vtUsernameChange = changes[STORAGE_KEYS.vtUsername];
    if (vtUsernameChange) {
      if (dom.vtUsername && !isFormDirty('vt-integration-form')) {
        dom.vtUsername.value = String(vtUsernameChange.newValue ?? '');
        resetFormDirtyStateIfClean('vt-integration-form');
      }
      void refreshVtIntegrationStatus();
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
      const editing: PresetScope[] = [];
      if (isFormDirty('vt-presets-form')) {
        editing.push('vt');
      }
      if (isFormDirty('abuse-presets-form')) {
        editing.push('abuse');
      }
      renderPresetInputs(normalizeScanPresetsStorage(changes[SCAN_PRESETS_KEY].newValue), editing);
      resetFormDirtyStateIfClean('vt-presets-form');
      resetFormDirtyStateIfClean('abuse-presets-form');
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
        repaintIntegrationStatuses();
        refreshPageIocListsI18n();
        showToast(t('toastSaved'));
      })
      .catch((err) => {
        console.error('[SkuldSight:options:languageSave]', err);
        showToast(chromeErrorMessage(t('toastErrLanguageSave')), 'error');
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

  dom.apiKey?.addEventListener('input', () => forgetDraftTestResult('vt'));
  dom.abuseApiKey?.addEventListener('input', () => forgetDraftTestResult('abuse'));
  dom.urlscanApiKey?.addEventListener('input', () => forgetDraftTestResult('urlscan'));

  dom.btnTestApi?.addEventListener('click', () => {
    void testVtConnection((dom.apiKey?.value || '').trim());
  });

  dom.btnClearVtKey?.addEventListener('click', async () => {
    if (!(await confirmKeyRemoval('VirusTotal'))) return;
    setButtonBusy(dom.btnClearVtKey, true);
    void clearApiKeyViaSw('vt')
      .then(() => {
        if (dom.apiKey) {
          dom.apiKey.value = '';
        }
        resetFormDirtyState('key-form');
        forgetDraftTestResult('vt');
        showToast(t('toastApiKeyCleared'));
        return loadStoredApiKeys();
      })
      .catch((err) => {
        console.error('[SkuldSight:options:apiKeyClear]', err);
        showToast(chromeErrorMessage(t('toastErrApiKeySave')), 'error');
      })
      .finally(() => setButtonBusy(dom.btnClearVtKey, false));
  });

  dom.btnClearAbuseKey?.addEventListener('click', async () => {
    if (!(await confirmKeyRemoval('AbuseIPDB'))) return;
    setButtonBusy(dom.btnClearAbuseKey, true);
    void clearApiKeyViaSw('abuse')
      .then(() => {
        if (dom.abuseApiKey) {
          dom.abuseApiKey.value = '';
        }
        resetFormDirtyState('abuse-key-form');
        forgetDraftTestResult('abuse');
        showToast(t('toastAbuseApiKeyCleared'));
        return loadStoredApiKeys();
      })
      .catch((err) => {
        console.error('[SkuldSight:options:abuseApiKeyClear]', err);
        showToast(chromeErrorMessage(t('toastErrAbuseApiKeySave')), 'error');
      })
      .finally(() => setButtonBusy(dom.btnClearAbuseKey, false));
  });

  dom.btnClearUrlscanKey?.addEventListener('click', async () => {
    if (!(await confirmKeyRemoval('URLScan.io'))) return;
    setButtonBusy(dom.btnClearUrlscanKey, true);
    void clearApiKeyViaSw('urlscan')
      .then(() => {
        if (dom.urlscanApiKey) dom.urlscanApiKey.value = '';
        resetFormDirtyState('urlscan-key-form');
        forgetDraftTestResult('urlscan');
        showToast(t('toastUrlscanApiKeyCleared'));
        return loadStoredApiKeys();
      })
      .catch((error) => {
        console.error('[SkuldSight:options:urlscanApiKeyClear]', error);
        showToast(chromeErrorMessage(t('toastErrUrlscanApiKeySave')), 'error');
      })
      .finally(() => setButtonBusy(dom.btnClearUrlscanKey, false));
  });

  dom.vtUsername?.addEventListener('input', () => dom.vtUsername?.removeAttribute('aria-invalid'));

  dom.vtIntegrationForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const vtUsername = (dom.vtUsername?.value ?? '').trim();
    if (vtUsername && !isVtUsername(vtUsername)) {
      dom.vtUsername?.setAttribute('aria-invalid', 'true');
      dom.vtUsername?.focus();
      notifyFormSaveFailed('vt-integration-form');
      showToast(t('toastErrVtUsername'), 'error');
      return;
    }
    if (dom.vtUsername) dom.vtUsername.value = vtUsername;
    const submitBtn = dom.vtIntegrationForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    withFormSubmit(
      'vt-integration-form',
      submitBtn,
      async () => {
        await saveIntegrationForm('vt', {
          extra: {
            [STORAGE_KEYS.scanFullUrls]: dom.scanFullUrls ? dom.scanFullUrls.checked : false,
            [STORAGE_KEYS.vtUsername]: vtUsername,
          },
        });
      },
      {
        successToastKey: 'toastVtSettingsSaved',
        errToastKey: 'toastErrSettingsSave',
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
        await saveIntegrationForm('abuse', {
          extra: {
            vtBatchUseAbuse: dom.batchUseAbuse ? dom.batchUseAbuse.checked : true,
          },
        });
      },
      {
        successToastKey: 'toastAbuseSettingsSaved',
        errToastKey: 'toastErrSettingsSave',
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
        await saveIntegrationForm('urlscan');
      },
      {
        successToastKey: 'toastUrlscanSettingsSaved',
        errToastKey: 'toastErrSettingsSave',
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
        await saveIntegrationForm('usom', {
          afterWrite: () => {
            notifySetupChecklistRefresh();
          },
        });
      },
      {
        successToastKey: 'toastUsomSettingsSaved',
        errToastKey: 'toastErrSettingsSave',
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
        const saved = await storageGet([API_KEY_TTL_DAYS_KEY]);
        const oldDays = normalizeApiKeyTtlDays(saved[API_KEY_TTL_DAYS_KEY]);
        const newDays = normalizeApiKeyTtlDays(dom.apiKeyTtlDays?.value);
        const lost = await keysLostBy(newDays, oldDays);
        if (lost.length && !(await showConfirm({
          title: t('optConfirmTtlTitle'),
          body: t('optConfirmTtlBody', { days: newDays, keys: lost.join(', ') }),
          confirmLabel: t('optConfirmTtlAction'),
          danger: true,
        }))) {
          // The other settings of the form are still saved.
          if (dom.apiKeyTtlDays) dom.apiKeyTtlDays.value = String(oldDays);
        }
        await storageSet({
          [NOTIFY_QUEUED_KEY]: !!dom.notifyQueued?.checked,
          [NOTIFY_NEWS_KEY]: !!dom.notifyNews?.checked,
          [NOTIFY_CONTEXT_KEY]: !!dom.notifyContext?.checked,
          [API_KEY_TTL_DAYS_KEY]: normalizeApiKeyTtlDays(dom.apiKeyTtlDays?.value),
        });
        await refreshAllIntegrationStatuses();
        await loadOtxApiKey(true);
        await loadAbusechApiKeys(true);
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
    if (!commitPendingPageRule()) {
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
          vtContentIocBadges: !!dom.contentIocBadges?.checked,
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
  syncPageIocControlsEnabled(!!dom.contentIocBadges?.checked);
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

  const savePresets = (
    form: HTMLFormElement | null,
    scope: PresetScope,
    toastKey: string,
  ): void => {
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      // Only this form's edits: the other one may hold changes the user has not saved.
      const map = readPresetInputs([scope]);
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

  savePresets(dom.vtPresetsForm, 'vt', 'toastVtPresetsSaved');
  savePresets(dom.abusePresetsForm, 'abuse', 'toastAbusePresetsSaved');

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
          showToast(chromeErrorMessage(t('toastErrHistoryClear')), 'error');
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
          showToast(chromeErrorMessage(t('toastErrBatchClear')), 'error');
        })
        .finally(() => setButtonBusy(dom.btnClearBatch, false));
    });
  });
}

/** Tüm options form/storage dinleyicilerini kaydeder. */
export function bindAllOptionsListeners(): void {
  bindAbusechOptions();
  bindOtxOptions();
  bindKeylessOptions(notifySetupChecklistRefresh);
  bindRateLimitSliders();
  bindFormReverted();
  bindPresetMatrixLiveUpdate();
  bindAbusePresetListeners();
  wirePresetRelDependencies();
  bindForms();
  bindStorageListener();
}
