// Options sayfası DOM referansları, storage sabitleri ve çalışma zamanı state'i.

import { STORAGE_KEYS } from '@/shared/core';

export const SCAN_PRESETS_KEY = STORAGE_KEYS.scanPresets;
export const COPY_SUMMARY_FIELDS_KEY = STORAGE_KEYS.copySummaryFields;
export const COPY_SUMMARY_CONFIG_KEY = STORAGE_KEYS.copySummaryConfig;
export const KIND_ORDER = ['ip', 'domain', 'url', 'file'] as const;

export interface PresetRowInputs {
  rel: HTMLInputElement | null;
  relSec: HTMLInputElement | null;
  engine: HTMLInputElement | null;
  mitre: HTMLInputElement | null;
  abuseReports: HTMLInputElement | null;
  abuseWindow: HTMLSelectElement | null;
  abuseOverall: HTMLSelectElement | null;
}

export type PresetName = 'quick' | 'detailed' | 'analyst';

export interface OptionsDom {
  keyForm: HTMLFormElement | null;
  langForm: HTMLFormElement | null;
  vtIntegrationForm: HTMLFormElement | null;
  abuseIntegrationForm: HTMLFormElement | null;
  urlscanIntegrationForm: HTMLFormElement | null;
  usomIntegrationForm: HTMLFormElement | null;
  generalForm: HTMLFormElement | null;
  vtPresetsForm: HTMLFormElement | null;
  abusePresetsForm: HTMLFormElement | null;
  btnResetVtPresets: HTMLButtonElement | null;
  btnResetAbusePresets: HTMLButtonElement | null;
  pageBadgesForm: HTMLFormElement | null;
  copySummaryForm: HTMLFormElement | null;
  btnCopySummaryTemplateReset: HTMLButtonElement | null;
  btnCopyProfileTriage: HTMLButtonElement | null;
  btnCopyProfileReport: HTMLButtonElement | null;
  uiLang: HTMLSelectElement | null;
  apiKey: HTMLInputElement | null;
  rateVtEnabled: HTMLInputElement | null;
  rateVtInterval: HTMLInputElement | null;
  rateVtIntervalLabel: HTMLSpanElement | null;
  rateAbuseEnabled: HTMLInputElement | null;
  rateAbuseInterval: HTMLInputElement | null;
  rateAbuseIntervalLabel: HTMLSpanElement | null;
  uiModePopup: HTMLInputElement | null;
  uiModeSidepanel: HTMLInputElement | null;
  batchUseAbuse: HTMLInputElement | null;
  notifyQueued: HTMLInputElement | null;
  notifyNews: HTMLInputElement | null;
  notifyContext: HTMLInputElement | null;
  apiKeyTtlDays: HTMLSelectElement | null;
  contentIocBadges: HTMLInputElement | null;
  scanFullUrls: HTMLInputElement | null;
  btnClearHistory: HTMLButtonElement | null;
  btnClearBatch: HTMLButtonElement | null;
  btnTestApi: HTMLButtonElement | null;
  btnClearVtKey: HTMLButtonElement | null;
  abuseKeyForm: HTMLFormElement | null;
  abuseApiKey: HTMLInputElement | null;
  btnTestAbuseApi: HTMLButtonElement | null;
  btnClearAbuseKey: HTMLButtonElement | null;
  urlscanKeyForm: HTMLFormElement | null;
  urlscanApiKey: HTMLInputElement | null;
  btnTestUrlscanApi: HTMLButtonElement | null;
  btnClearUrlscanKey: HTMLButtonElement | null;
  toast: HTMLElement | null;
  toastText: HTMLElement | null;
  tabIntegrations: HTMLButtonElement | null;
  vtIntegrationStatus: HTMLElement | null;
  abuseIntegrationStatus: HTMLElement | null;
  urlscanIntegrationStatus: HTMLElement | null;
  vtQuotaHint: HTMLElement | null;
  setupChecklist: HTMLElement | null;
  setupChecklistDismiss: HTMLButtonElement | null;
  btnThemeToggle: HTMLButtonElement | null;
  themeIconSun: HTMLElement | null;
  themeIconMoon: HTMLElement | null;
  btnToggleVtKey: HTMLButtonElement | null;
  btnToggleAbuseKey: HTMLButtonElement | null;
  btnToggleUrlscanKey: HTMLButtonElement | null;
  unsavedBar: HTMLElement | null;
  unsavedSave: HTMLButtonElement | null;
  unsavedRevert: HTMLButtonElement | null;
  newsSourcesForm: HTMLFormElement | null;
  newsSourcesList: HTMLUListElement | null;
  newsSourcesActiveCount: HTMLElement | null;
  btnResetNewsSources: HTMLButtonElement | null;
  btnEnableAllNewsSources: HTMLButtonElement | null;
  btnDisableAllNewsSources: HTMLButtonElement | null;
}

export interface OptionsState {
  toastTimerId: number;
  toastHideTimerId: number;
}

export const dom: OptionsDom = {
  keyForm: document.getElementById('key-form') as HTMLFormElement | null,
  langForm: document.getElementById('lang-form') as HTMLFormElement | null,
  vtIntegrationForm: document.getElementById('vt-integration-form') as HTMLFormElement | null,
  abuseIntegrationForm: document.getElementById('abuse-integration-form') as HTMLFormElement | null,
  urlscanIntegrationForm: document.getElementById('urlscan-integration-form') as HTMLFormElement | null,
  usomIntegrationForm: document.getElementById('usom-integration-form') as HTMLFormElement | null,
  generalForm: document.getElementById('general-form') as HTMLFormElement | null,
  vtPresetsForm: document.getElementById('vt-presets-form') as HTMLFormElement | null,
  abusePresetsForm: document.getElementById('abuse-presets-form') as HTMLFormElement | null,
  btnResetVtPresets: document.getElementById('btn-reset-vt-presets') as HTMLButtonElement | null,
  btnResetAbusePresets: document.getElementById('btn-reset-abuse-presets') as HTMLButtonElement | null,
  pageBadgesForm: document.getElementById('page-badges-form') as HTMLFormElement | null,
  copySummaryForm: document.getElementById('copy-summary-form') as HTMLFormElement | null,
  btnCopySummaryTemplateReset: document.getElementById(
    'btn-copy-summary-template-reset',
  ) as HTMLButtonElement | null,
  btnCopyProfileTriage: document.getElementById('btn-copy-profile-triage') as HTMLButtonElement | null,
  btnCopyProfileReport: document.getElementById('btn-copy-profile-report') as HTMLButtonElement | null,
  uiLang: document.getElementById('ui-lang') as HTMLSelectElement | null,
  apiKey: document.getElementById('api-key') as HTMLInputElement | null,
  rateVtEnabled: document.getElementById('rate-vt-enabled') as HTMLInputElement | null,
  rateVtInterval: document.getElementById('rate-vt-interval') as HTMLInputElement | null,
  rateVtIntervalLabel: document.getElementById('rate-vt-interval-label') as HTMLSpanElement | null,
  rateAbuseEnabled: document.getElementById('rate-abuse-enabled') as HTMLInputElement | null,
  rateAbuseInterval: document.getElementById('rate-abuse-interval') as HTMLInputElement | null,
  rateAbuseIntervalLabel: document.getElementById('rate-abuse-interval-label') as HTMLSpanElement | null,
  uiModePopup: document.getElementById('ui-mode-popup') as HTMLInputElement | null,
  uiModeSidepanel: document.getElementById('ui-mode-sidepanel') as HTMLInputElement | null,
  batchUseAbuse: document.getElementById('batch-use-abuse') as HTMLInputElement | null,
  notifyQueued: document.getElementById('notify-queued') as HTMLInputElement | null,
  notifyNews: document.getElementById('notify-news') as HTMLInputElement | null,
  notifyContext: document.getElementById('notify-context') as HTMLInputElement | null,
  apiKeyTtlDays: document.getElementById('api-key-ttl-days') as HTMLSelectElement | null,
  contentIocBadges: document.getElementById('content-ioc-badges') as HTMLInputElement | null,
  scanFullUrls: document.getElementById('scan-full-urls') as HTMLInputElement | null,
  btnClearHistory: document.getElementById('btn-clear-history') as HTMLButtonElement | null,
  btnClearBatch: document.getElementById('btn-clear-batch') as HTMLButtonElement | null,
  btnTestApi: document.getElementById('btn-test-api') as HTMLButtonElement | null,
  btnClearVtKey: document.getElementById('btn-clear-vt-key') as HTMLButtonElement | null,
  abuseKeyForm: document.getElementById('abuse-key-form') as HTMLFormElement | null,
  abuseApiKey: document.getElementById('abuse-api-key') as HTMLInputElement | null,
  btnTestAbuseApi: document.getElementById('btn-test-abuse-api') as HTMLButtonElement | null,
  btnClearAbuseKey: document.getElementById('btn-clear-abuse-key') as HTMLButtonElement | null,
  urlscanKeyForm: document.getElementById('urlscan-key-form') as HTMLFormElement | null,
  urlscanApiKey: document.getElementById('urlscan-api-key') as HTMLInputElement | null,
  btnTestUrlscanApi: document.getElementById('btn-test-urlscan-api') as HTMLButtonElement | null,
  btnClearUrlscanKey: document.getElementById('btn-clear-urlscan-key') as HTMLButtonElement | null,
  toast: document.getElementById('toast'),
  toastText: document.getElementById('toast-text'),
  tabIntegrations: document.getElementById('tab-integrations') as HTMLButtonElement | null,
  vtIntegrationStatus: document.getElementById('vt-integration-status'),
  abuseIntegrationStatus: document.getElementById('abuse-integration-status'),
  urlscanIntegrationStatus: document.getElementById('urlscan-integration-status'),
  vtQuotaHint: document.getElementById('vt-quota-hint'),
  setupChecklist: document.getElementById('setup-checklist'),
  setupChecklistDismiss: document.getElementById('btn-setup-checklist-dismiss') as HTMLButtonElement | null,
  btnThemeToggle: document.getElementById('btn-theme-toggle') as HTMLButtonElement | null,
  themeIconSun: document.querySelector('.options-theme-icon-sun'),
  themeIconMoon: document.querySelector('.options-theme-icon-moon'),
  btnToggleVtKey: document.getElementById('btn-toggle-vt-key') as HTMLButtonElement | null,
  btnToggleAbuseKey: document.getElementById('btn-toggle-abuse-key') as HTMLButtonElement | null,
  btnToggleUrlscanKey: document.getElementById('btn-toggle-urlscan-key') as HTMLButtonElement | null,
  unsavedBar: document.getElementById('unsaved-bar'),
  unsavedSave: document.getElementById('btn-unsaved-save') as HTMLButtonElement | null,
  unsavedRevert: document.getElementById('btn-unsaved-revert') as HTMLButtonElement | null,
  newsSourcesForm: document.getElementById('news-sources-form') as HTMLFormElement | null,
  newsSourcesList: document.getElementById('news-sources-list') as HTMLUListElement | null,
  newsSourcesActiveCount: document.getElementById('news-sources-active-count'),
  btnResetNewsSources: document.getElementById('btn-reset-news-sources') as HTMLButtonElement | null,
  btnEnableAllNewsSources: document.getElementById('btn-enable-all-news-sources') as HTMLButtonElement | null,
  btnDisableAllNewsSources: document.getElementById('btn-disable-all-news-sources') as HTMLButtonElement | null,
};

export const state: OptionsState = {
  toastTimerId: 0,
  toastHideTimerId: 0,
};

export const presetInputs: Record<PresetName, PresetRowInputs> = {
  quick: {
    rel: null,
    relSec: null,
    engine: null,
    mitre: null,
    abuseReports: null,
    abuseWindow: null,
    abuseOverall: null,
  },
  detailed: {
    rel: null,
    relSec: null,
    engine: null,
    mitre: null,
    abuseReports: null,
    abuseWindow: null,
    abuseOverall: null,
  },
  analyst: {
    rel: null,
    relSec: null,
    engine: null,
    mitre: null,
    abuseReports: null,
    abuseWindow: null,
    abuseOverall: null,
  },
};
/** Şablon render sonrası preset form elemanı referanslarını yeniler. */
export function refreshDynamicDomRefs(): void {
  (['quick', 'detailed', 'analyst'] as const).forEach((name) => {
    presetInputs[name] = {
      rel: document.getElementById(`preset-${name}-rel`) as HTMLInputElement | null,
      relSec: document.getElementById(`preset-${name}-relsec`) as HTMLInputElement | null,
      engine: document.getElementById(`preset-${name}-engine`) as HTMLInputElement | null,
      mitre: document.getElementById(`preset-${name}-mitre`) as HTMLInputElement | null,
      abuseReports: document.getElementById(`preset-${name}-abuse-reports`) as HTMLInputElement | null,
      abuseWindow: document.getElementById(`preset-${name}-abuse-window`) as HTMLSelectElement | null,
      abuseOverall: document.getElementById(`preset-${name}-abuse-overall`) as HTMLSelectElement | null,
    };
  });
}
