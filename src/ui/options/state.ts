// Options sayfası DOM referansları, storage sabitleri ve çalışma zamanı state'i.

import { STORAGE_KEYS } from '@/shared/core';
import { normalizeAnalytics } from '@/shared/analytics';

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const SCAN_PRESETS_KEY = STORAGE_KEYS.scanPresets;
export const COPY_SUMMARY_FIELDS_KEY = STORAGE_KEYS.copySummaryFields;
export const ANALYTICS_KEY = STORAGE_KEYS.analytics;
/** Analitik paneli için birlikte okunan storage anahtarları. */
export const OPTIONS_DASHBOARD_KEYS = [ANALYTICS_KEY, 'vtBatchHistory'] as const;
export const KIND_ORDER = ['ip', 'domain', 'url', 'file'] as const;
export const TIMELINE_DAYS = 14;

export { normalizeAnalytics };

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
  generalForm: HTMLFormElement | null;
  vtPresetsForm: HTMLFormElement | null;
  abusePresetsForm: HTMLFormElement | null;
  btnResetVtPresets: HTMLButtonElement | null;
  btnResetAbusePresets: HTMLButtonElement | null;
  pageBadgesForm: HTMLFormElement | null;
  heimdallForm: HTMLFormElement | null;
  copySummaryForm: HTMLFormElement | null;
  btnCopySummaryTemplateReset: HTMLButtonElement | null;
  btnCopyPresetMinimal: HTMLButtonElement | null;
  btnCopyPresetAnalyst: HTMLButtonElement | null;
  btnCopyPresetFull: HTMLButtonElement | null;
  copyMatrixToggles: HTMLButtonElement[];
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
  contentIocBadges: HTMLInputElement | null;
  heimdallEnabled: HTMLInputElement | null;
  scanFullUrls: HTMLInputElement | null;
  blacklist: HTMLTextAreaElement | null;
  btnClearHistory: HTMLButtonElement | null;
  btnClearBatch: HTMLButtonElement | null;
  btnTestApi: HTMLButtonElement | null;
  abuseKeyForm: HTMLFormElement | null;
  abuseApiKey: HTMLInputElement | null;
  btnTestAbuseApi: HTMLButtonElement | null;
  toast: HTMLElement | null;
  toastText: HTMLElement | null;
  kpiTotal: HTMLElement | null;
  kpiMal: HTMLElement | null;
  kpiSusp: HTMLElement | null;
  kpiKind: HTMLElement | null;
  kpiKindSub: HTMLElement | null;
  kpiAbuseLookups: HTMLElement | null;
  kpiAbuseSub: HTMLElement | null;
  chartDonut: SVGSVGElement | null;
  chartDonutLegend: HTMLUListElement | null;
  chartDonutMeta: HTMLElement | null;
  chartBars: HTMLElement | null;
  chartBarsMeta: HTMLElement | null;
  chartTimeline: HTMLElement | null;
  chartTimelineMeta: HTMLElement | null;
  chartBatch: SVGSVGElement | null;
  chartBatchMeta: HTMLElement | null;
  chartBatchStat: HTMLElement | null;
  chartBatchLegend: HTMLUListElement | null;
  tabIntegrations: HTMLButtonElement | null;
  vtIntegrationStatus: HTMLElement | null;
  abuseIntegrationStatus: HTMLElement | null;
  vtQuotaHint: HTMLElement | null;
  setupChecklist: HTMLElement | null;
  setupChecklistDismiss: HTMLButtonElement | null;
  btnThemeToggle: HTMLButtonElement | null;
  themeIconSun: HTMLElement | null;
  themeIconMoon: HTMLElement | null;
  btnToggleVtKey: HTMLButtonElement | null;
  btnToggleAbuseKey: HTMLButtonElement | null;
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
  analyticsRafId: number;
  analyticsQueued: boolean;
  lastAnalyticsSnapshot: {
    analytics: unknown;
    batches: unknown;
  } | null;
  lastKpiSig: string;
  lastDonutSig: string;
  lastBarsSig: string;
  lastTimelineSig: string;
  lastBatchSig: string;
  toastTimerId: number;
  toastHideTimerId: number;
}

export const dom: OptionsDom = {
  keyForm: document.getElementById('key-form') as HTMLFormElement | null,
  langForm: document.getElementById('lang-form') as HTMLFormElement | null,
  vtIntegrationForm: document.getElementById('vt-integration-form') as HTMLFormElement | null,
  abuseIntegrationForm: document.getElementById('abuse-integration-form') as HTMLFormElement | null,
  generalForm: document.getElementById('general-form') as HTMLFormElement | null,
  vtPresetsForm: document.getElementById('vt-presets-form') as HTMLFormElement | null,
  abusePresetsForm: document.getElementById('abuse-presets-form') as HTMLFormElement | null,
  btnResetVtPresets: document.getElementById('btn-reset-vt-presets') as HTMLButtonElement | null,
  btnResetAbusePresets: document.getElementById('btn-reset-abuse-presets') as HTMLButtonElement | null,
  pageBadgesForm: document.getElementById('page-badges-form') as HTMLFormElement | null,
  heimdallForm: document.getElementById('heimdall-form') as HTMLFormElement | null,
  copySummaryForm: document.getElementById('copy-summary-form') as HTMLFormElement | null,
  btnCopySummaryTemplateReset: document.getElementById(
    'btn-copy-summary-template-reset',
  ) as HTMLButtonElement | null,
  btnCopyPresetMinimal: document.getElementById('btn-copy-preset-minimal') as HTMLButtonElement | null,
  btnCopyPresetAnalyst: document.getElementById('btn-copy-preset-analyst') as HTMLButtonElement | null,
  btnCopyPresetFull: document.getElementById('btn-copy-preset-full') as HTMLButtonElement | null,
  copyMatrixToggles: [],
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
  contentIocBadges: document.getElementById('content-ioc-badges') as HTMLInputElement | null,
  heimdallEnabled: document.getElementById('heimdall-enabled') as HTMLInputElement | null,
  scanFullUrls: document.getElementById('scan-full-urls') as HTMLInputElement | null,
  blacklist: document.getElementById('domain-badge-blacklist') as HTMLTextAreaElement | null,
  btnClearHistory: document.getElementById('btn-clear-history') as HTMLButtonElement | null,
  btnClearBatch: document.getElementById('btn-clear-batch') as HTMLButtonElement | null,
  btnTestApi: document.getElementById('btn-test-api') as HTMLButtonElement | null,
  abuseKeyForm: document.getElementById('abuse-key-form') as HTMLFormElement | null,
  abuseApiKey: document.getElementById('abuse-api-key') as HTMLInputElement | null,
  btnTestAbuseApi: document.getElementById('btn-test-abuse-api') as HTMLButtonElement | null,
  toast: document.getElementById('toast'),
  toastText: document.getElementById('toast-text'),
  kpiTotal: document.getElementById('kpi-total'),
  kpiMal: document.getElementById('kpi-mal'),
  kpiSusp: document.getElementById('kpi-susp'),
  kpiKind: document.getElementById('kpi-kind'),
  kpiKindSub: document.getElementById('kpi-kind-sub'),
  kpiAbuseLookups: document.getElementById('kpi-abuse-lookups'),
  kpiAbuseSub: document.getElementById('kpi-abuse-sub'),
  chartDonut: document.getElementById('chart-donut') as SVGSVGElement | null,
  chartDonutLegend: document.getElementById('chart-donut-legend') as HTMLUListElement | null,
  chartDonutMeta: document.getElementById('chart-donut-meta'),
  chartBars: document.getElementById('chart-bars'),
  chartBarsMeta: document.getElementById('chart-bars-meta'),
  chartTimeline: document.getElementById('chart-timeline'),
  chartTimelineMeta: document.getElementById('chart-timeline-meta'),
  chartBatch: document.getElementById('chart-batch') as SVGSVGElement | null,
  chartBatchMeta: document.getElementById('chart-batch-meta'),
  chartBatchStat: document.getElementById('chart-batch-stat'),
  chartBatchLegend: document.getElementById('chart-batch-legend') as HTMLUListElement | null,
  tabIntegrations: document.getElementById('tab-integrations') as HTMLButtonElement | null,
  vtIntegrationStatus: document.getElementById('vt-integration-status'),
  abuseIntegrationStatus: document.getElementById('abuse-integration-status'),
  vtQuotaHint: document.getElementById('vt-quota-hint'),
  setupChecklist: document.getElementById('setup-checklist'),
  setupChecklistDismiss: document.getElementById('btn-setup-checklist-dismiss') as HTMLButtonElement | null,
  btnThemeToggle: document.getElementById('btn-theme-toggle') as HTMLButtonElement | null,
  themeIconSun: document.querySelector('.options-theme-icon-sun'),
  themeIconMoon: document.querySelector('.options-theme-icon-moon'),
  btnToggleVtKey: document.getElementById('btn-toggle-vt-key') as HTMLButtonElement | null,
  btnToggleAbuseKey: document.getElementById('btn-toggle-abuse-key') as HTMLButtonElement | null,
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
  analyticsRafId: 0,
  analyticsQueued: false,
  lastAnalyticsSnapshot: null,
  lastKpiSig: '',
  lastDonutSig: '',
  lastBarsSig: '',
  lastTimelineSig: '',
  lastBatchSig: '',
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
/** Şablon render sonrası preset ve kopya matrisi form elemanı referanslarını yeniler. */
export function refreshDynamicDomRefs(): void {
  dom.copyMatrixToggles = Array.from(document.querySelectorAll<HTMLButtonElement>('.copy-matrix-toggle'));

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
