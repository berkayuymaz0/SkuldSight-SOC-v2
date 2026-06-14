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

import { refreshAnalytics, renderAnalytics } from './analytics';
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
  readIntegrationRateLimitsFromForm,
  readPresetInputs,
  renderPresetInputs,
  renderPresetMatrix,
  resetScanPresetsToDefaults,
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
    }
    if (changes.vtDomainBadgeBlacklist && dom.blacklist) {
      dom.blacklist.value = String(changes.vtDomainBadgeBlacklist.newValue || '');
    }
    if (changes[COPY_SUMMARY_FIELDS_KEY]) {
      setCopySummaryFieldsToForm(changes[COPY_SUMMARY_FIELDS_KEY].newValue);
    }
    if (changes[SCAN_PRESETS_KEY]) {
      renderPresetInputs(normalizeScanPresetsStorage(changes[SCAN_PRESETS_KEY].newValue));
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
        scheduleAnalyticsRefresh(true);
        showToast(t('toastSaved'));
      })
      .catch(() => {
        showToast(chromeErrorMessage('Language save failed'));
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
      .then(() => showToast(t('toastApiSaved')))
      .catch(() => showToast(chromeErrorMessage('API key save failed')))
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
      .then(() => showToast(t('toastAbuseApiSaved')))
      .catch(() => showToast(chromeErrorMessage('AbuseIPDB key save failed')))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.btnTestAbuseApi?.addEventListener('click', () => {
    void testAbuseConnection(String(dom.abuseApiKey?.value || '').trim());
  });

  dom.btnTestApi?.addEventListener('click', () => {
    void testVtConnection((dom.apiKey?.value || '').trim());
  });

  dom.behaviorForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const limits = readIntegrationRateLimitsFromForm();
    const submitBtn = dom.behaviorForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageSet({
      [INTEGRATION_RATE_LIMITS_KEY]: limits,
      vtBatchUseAbuse: dom.batchUseAbuse ? dom.batchUseAbuse.checked : true,
      [NOTIFY_QUEUED_KEY]: !!dom.notifyQueued?.checked,
      [NOTIFY_NEWS_KEY]: !!dom.notifyNews?.checked,
      [NOTIFY_CONTEXT_KEY]: !!dom.notifyContext?.checked,
      vtContentIocBadges: dom.contentIocBadges ? dom.contentIocBadges.checked : true,
      [STORAGE_KEYS.scanFullUrls]: dom.scanFullUrls ? dom.scanFullUrls.checked : false,
    })
      .then(() => showToast(t('toastBehaviorSaved')))
      .catch(() => showToast(chromeErrorMessage('Behavior save failed')))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.blacklistForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitBtn = dom.blacklistForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageSet({
      vtDomainBadgeBlacklist: dom.blacklist ? String(dom.blacklist.value || '').trim() : '',
    })
      .then(() => showToast(t('toastBlacklistSaved')))
      .catch(() => showToast(chromeErrorMessage('Blacklist save failed')))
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
      })
      .catch(() => showToast(chromeErrorMessage('Copy summary fields save failed')))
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
      btn.classList.toggle('is-on', !isOn);
    });
  });

  dom.btnResetScanPresets?.addEventListener('click', () => {
    resetScanPresetsToDefaults();
  });

  dom.presetsForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const map = normalizeScanPresetsMap(readPresetInputs());
    const submitBtn = dom.presetsForm?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    setButtonBusy(submitBtn, true);
    void storageSet({ [SCAN_PRESETS_KEY]: storagePayloadFromPresets(map) })
      .then(() => showToast(t('toastScanPresetsSaved')))
      .catch(() => showToast(chromeErrorMessage('Preset save failed')))
      .finally(() => setButtonBusy(submitBtn, false));
  });

  dom.btnClearHistory?.addEventListener('click', () => {
    if (!window.confirm(t('optConfirmClearHistory'))) {
      return;
    }
    setButtonBusy(dom.btnClearHistory, true);
    void storageSet({ vtRecentHistory: [] })
      .then(() => showToast(t('toastHistoryCleared')))
      .catch(() => showToast(chromeErrorMessage('History clear failed')))
      .finally(() => setButtonBusy(dom.btnClearHistory, false));
  });

  dom.btnClearBatch?.addEventListener('click', () => {
    if (!window.confirm(t('optConfirmClearBatch'))) {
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
      .catch(() => showToast(chromeErrorMessage('Batch clear failed')))
      .finally(() => setButtonBusy(dom.btnClearBatch, false));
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
