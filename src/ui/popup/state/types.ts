// Popup ortak durumu — tarama sonuç tipleri, storage anahtarları ve DOM ref arayüzü.

import type { ScanResultPayload } from '@/core/schemas/ui-scan-payload';
import { STORAGE_KEYS } from '@/shared/core';

export type { ScanResultPayload, RelationshipPreview } from '@/core/schemas/ui-scan-payload';

/** Service worker yeniden başladıysa tek tarama zaman aşımına düşmeden önceki üst bekleme süresi. */
export const SINGLE_SCAN_TIMEOUT_MS = 180000;

export const NEWS_READ_MAP_KEY = STORAGE_KEYS.newsReadMap;
export const VT_NEWS_CACHE_KEY = STORAGE_KEYS.newsCache;
export const VT_NEWS_FETCHED_AT_KEY = STORAGE_KEYS.newsFetchedAt;
export const VT_USOM_CACHE_KEY = STORAGE_KEYS.usomCache;
export const VT_USOM_FETCHED_AT_KEY = STORAGE_KEYS.usomFetchedAt;
export const POPUP_ACTIVE_TAB_KEY = STORAGE_KEYS.popupActiveTab;
export const CONTEXT_SCAN_RESULT_KEY = STORAGE_KEYS.contextScanResult;
export const COPY_SUMMARY_FIELDS_KEY = STORAGE_KEYS.copySummaryFields;
export const SCAN_PRESET_KEY = STORAGE_KEYS.scanPreset;
export const SCAN_PRESETS_KEY = STORAGE_KEYS.scanPresets;

export interface BatchExportRow {
  source_file: string;
  line_no: number;
  input_raw: string;
  input_scanned: string;
  status: string;
  ioc: string;
  type: string;
  threat: string;
  mal: string | number;
  susp: string | number;
  und: string | number;
  harmless: string | number;
  timeout: string | number;
  failure: string | number;
  detected_engines: string | number;
  total_engines: string | number;
  ratio: string;
  rep: string | number;
  permalink: string;
  error: string;
  detail_creation_date: string;
  detail_first_seen: string;
  detail_last_seen: string;
  detail_last_analysis: string;
  detail_registrar: string;
  detail_country: string;
  detail_asn: string;
  detail_as_owner: string;
  detail_tags: string;
  suggested_label: string;
  threat_severity: string;
  details_summary: string;
  abuse_enabled: string;
  abuse_confidence_score: string | number;
  abuse_total_reports: string | number;
  abuse_overall_window_days: string | number;
  abuse_recent_reports: string | number;
  abuse_top_category: string;
  abuse_last_reported_utc: string;
  vt_threat_level: string;
  abuse_threat_level: string;
  scanned_at: string;
}

export interface BatchSummaryRow {
  status: string;
  threat: string;
  ioc: string;
  type: string;
}

export interface BatchHistoryEntry {
  fileName?: string;
  total?: number;
  ts?: number;
  counts?: Record<string, number>;
  topRiskItems?: Array<{ ioc?: string; threatLevel?: string }>;
  csv?: string;
  csvFileName?: string;
}

export interface BatchLineEl extends HTMLLIElement {
  _lineTextEl?: HTMLSpanElement;
  _statusEl?: HTMLSpanElement;
}

export interface FeedPayload extends Record<string, unknown> {
  items?: Array<Record<string, unknown>>;
  fetchedAt?: number;
  cached?: boolean;
  stale?: boolean;
  warning?: string;
}

/** Tekil tarama oturumu, sonuç ve preset durumu. */
export interface ScanUiState {
  queueTimer: number | null;
  lastResultPayload: ScanResultPayload | null;
  singleScanTimer: number | null;
  /** Timer'ın ait olduğu scanSessionId; stale sonuçların aktif timer'ı silmesini önler. */
  singleScanTimerSessionId: number;
  scanSessionId: number;
  recentOpenRequestId: number;
  batchUseAbuse: boolean;
  batchPort: chrome.runtime.Port | null;
  singleScanPort: chrome.runtime.Port | null;
  batchUserCancelled: boolean;
  vtReanalyzeStatusIocKey: string;
  scanPresets: import('@/shared').ScanPresetsMap;
}

/** Toplu tarama geçmişi ve dışa aktarma tamponları. */
export interface BatchUiState {
  lastBatchExportRows: BatchExportRow[];
  lastBatchSummaryRows: BatchSummaryRow[];
  lastBatchSourceLines: string[];
  lastImportedFileName: string;
  activeRecentTab: 'general' | 'batch';
}

/** Haber/USOM feed sekmeleri ve arama filtreleri. */
export interface FeedUiState {
  activeTab: 'scan' | 'news' | 'usom';
  newsLoading: boolean;
  usomLoading: boolean;
  usomAddrLoading: boolean;
  lastNewsPayload: FeedPayload | null;
  lastUsomPayload: FeedPayload | null;
  lastUsomAddrResult: import('@/core/schemas/feeds').UsomAddressSearchResponse | null;
  newsSourceValue: string;
  newsSearchValue: string;
  usomSearchValue: string;
  usomView: 'alerts' | 'addresses';
  usomAddrQuery: string;
  usomAddrType: '' | 'domain' | 'url' | 'ip' | 'ip6' | 'ip6net';
  expandedUsomKey: string;
  usomDetailCache: Record<string, Record<string, unknown>>;
  newsReadMap: Record<string, boolean>;
  newsNewKeys: Record<string, boolean>;
  lastNewsFetchAt: number;
  lastUsomFetchAt: number;
}

/** Maskot, toast ve kopya özeti gibi popup krom durumu. */
export interface PopupChromeUiState {
  copyToastTimer: number | null;
  scrollResultDelayTimer: number | null;
  characterTurnTimer: number | null;
  characterPauseTimer: number | null;
  lastMascotBubbleIndex: number;
  nextBubbleKind: 'humor' | 'technical';
  nextTechnicalCategoryIndex: number;
  copySummaryFields: import('@/shared').CopySummaryFields | null;
}

/** Popup modüllerinin paylaştığı birleşik durum tipi. */
export type PopupState = ScanUiState & BatchUiState & FeedUiState & PopupChromeUiState;

export interface PopupDom {
  input: HTMLTextAreaElement | null;
  inputSurfaceCard: HTMLElement | null;
  btnScanInputExpand: HTMLButtonElement | null;
  scanCompactPreview: HTMLElement | null;
  presetQuick: HTMLButtonElement | null;
  presetDetailed: HTMLButtonElement | null;
  presetAnalyst: HTMLButtonElement | null;
  btnScan: HTMLButtonElement | null;
  btnFileAction: HTMLButtonElement | null;
  btnOptions: HTMLButtonElement | null;
  btnOptionsInline: HTMLButtonElement | null;
  btnLangToggle: HTMLButtonElement | null;
  langToggleLabel: HTMLElement | null;
  btnThemeToggle: HTMLButtonElement | null;
  btnCopySummary: HTMLButtonElement | null;
  btnClearRecent: HTMLButtonElement | null;
  connStatus: HTMLElement | null;
  batchWrap: HTMLElement | null;
  btnBatchStop: HTMLButtonElement | null;
  btnBatchDownload: HTMLButtonElement | null;
  batchProgressLabel: HTMLElement | null;
  batchBarFill: HTMLElement | null;
  batchLinesEl: HTMLUListElement | null;
  resultWrap: HTMLElement | null;
  btnResultClose: HTMLButtonElement | null;
  resultCard: HTMLElement | null;
  resultKind: HTMLElement | null;
  resultIoc: HTMLElement | null;
  resultVerdict: HTMLElement | null;
  resultThreatDashboard: HTMLElement | null;
  resultChart: HTMLElement | null;
  resultChartRatio: HTMLElement | null;
  resultChartBar: HTMLElement | null;
  resultChartLegend: HTMLElement | null;
  resultVtEmpty: HTMLElement | null;
  resultVtFreshness: HTMLElement | null;
  resultVtPill: HTMLElement | null;
  resultVtInlineSummary: HTMLElement | null;
  resultVtDetails: HTMLDetailsElement | null;
  btnVtReanalyze: HTMLButtonElement | null;
  vtReanalyzeStatus: HTMLElement | null;
  resultAbuseCard: HTMLDetailsElement | null;
  resultAbusePill: HTMLElement | null;
  resultAbuseInlineSummary: HTMLElement | null;
  resultUsomCard: HTMLDetailsElement | null;
  resultUsomPill: HTMLElement | null;
  resultUsomInlineSummary: HTMLElement | null;
  resultEngineBlock: HTMLElement | null;
  resultEngineSummary: HTMLElement | null;
  resultEngineList: HTMLUListElement | null;
  resultRelBlock: HTMLElement | null;
  resultRelCaption: HTMLElement | null;
  resultRelError: HTMLElement | null;
  resultRelList: HTMLUListElement | null;
  resultMitreBlock: HTMLElement | null;
  resultMitreError: HTMLElement | null;
  resultMitreMeta: HTMLElement | null;
  resultMitreList: HTMLUListElement | null;
  resultSandboxBlock: HTMLElement | null;
  resultSandboxList: HTMLUListElement | null;
  resultSandboxDetails: HTMLDetailsElement | null;
  resultDetailsBlock: HTMLElement | null;
  resultDetailsEl: HTMLElement | null;
  resultEngineDetails: HTMLDetailsElement | null;
  resultRelDetails: HTMLDetailsElement | null;
  resultMitreDetails: HTMLDetailsElement | null;
  resultDetailsCollapsible: HTMLDetailsElement | null;
  resultCustomVerdictCard: HTMLElement | null;
  resultCustomVerdictPill: HTMLElement | null;
  resultCustomVerdictBlock: HTMLElement | null;
  resultCustomVerdictMeta: HTMLElement | null;
  resultCustomVerdictReasons: HTMLUListElement | null;
  resultCustomVerdictEmpty: HTMLElement | null;
  resultLiveAnnounce: HTMLElement | null;
  resultHeroSubline: HTMLElement | null;
  resultHeroTags: HTMLElement | null;
  resultHeroChips: HTMLElement | null;
  resultReputation: HTMLElement | null;
  resultRepSep: HTMLElement | null;
  scanQuotaHint: HTMLElement | null;
  vtQuotaHint: HTMLElement | null;
  copyToast: HTMLElement | null;
  resultLink: HTMLAnchorElement | null;
  resultAbuseBlock: HTMLElement | null;
  resultUsomBlock: HTMLElement | null;
  errorMsg: HTMLElement | null;
  noKeyHint: HTMLElement | null;
  queueBadge: HTMLElement | null;
  recentList: HTMLUListElement | null;
  recentEmpty: HTMLElement | null;
  recentTabGeneral: HTMLButtonElement | null;
  recentTabBatch: HTMLButtonElement | null;
  recentPanelGeneral: HTMLElement | null;
  recentPanelBatch: HTMLElement | null;
  batchHistoryList: HTMLUListElement | null;
  batchHistoryEmpty: HTMLElement | null;
  fileIocList: HTMLInputElement | null;
  tabScan: HTMLButtonElement | null;
  tabNews: HTMLButtonElement | null;
  tabUsom: HTMLButtonElement | null;
  panelScan: HTMLElement | null;
  panelNews: HTMLElement | null;
  panelUsom: HTMLElement | null;
  btnNewsRefresh: HTMLButtonElement | null;
  newsActions: HTMLElement | null;
  newsUpdatedAt: HTMLElement | null;
  newsStatus: HTMLElement | null;
  newsList: HTMLUListElement | null;
  newsEmpty: HTMLElement | null;
  newsSourceWrap: HTMLElement | null;
  btnNewsSourceFilter: HTMLButtonElement | null;
  newsSourceFilter: HTMLSelectElement | null;
  newsSearchWrap: HTMLElement | null;
  btnNewsSearch: HTMLButtonElement | null;
  newsSearch: HTMLInputElement | null;
  btnUsomRefresh: HTMLButtonElement | null;
  usomUpdatedAt: HTMLElement | null;
  usomStatus: HTMLElement | null;
  usomList: HTMLUListElement | null;
  usomEmpty: HTMLElement | null;
  usomSearch: HTMLInputElement | null;
  usomSegAlerts: HTMLButtonElement | null;
  usomSegAddresses: HTMLButtonElement | null;
  usomViewAlerts: HTMLElement | null;
  usomViewAddresses: HTMLElement | null;
  usomAddrSearch: HTMLInputElement | null;
  usomAddrType: HTMLSelectElement | null;
  btnUsomAddrSearch: HTMLButtonElement | null;
  usomAddrStatus: HTMLElement | null;
  usomAddrList: HTMLUListElement | null;
  usomAddrEmpty: HTMLElement | null;
  characterSprite: HTMLElement | null;
  mascotBubble: HTMLElement | null;
  mascotHost: HTMLElement | null;
}
