import type { PopupDom } from './types';

export const dom: PopupDom = {
  input: null,
  inputSurfaceCard: null,
  btnScanInputExpand: null,
  btnCompactStop: null,
  btnRescan: null,
  btnErrorRescan: null,
  btnScanInputCollapse: null,
  scanCompactPreview: null,
  presetQuick: null,
  presetDetailed: null,
  presetAnalyst: null,
  btnScan: null,
  btnSingleStop: null,
  btnFileAction: null,
  btnOptions: null,
  btnOptionsInline: null,
  btnLangToggle: null,
  langToggleLabel: null,
  btnThemeToggle: null,
  btnCopySummary: null,
  btnClearRecent: null,
  connStatus: null,
  batchWrap: null,
  btnBatchStop: null,
  btnBatchDownload: null,
  batchProgressLabel: null,
  batchBarFill: null,
  batchLinesEl: null,
  resultWrap: null,
  btnResultClose: null,
  btnBatchBack: null,
  btnCopyIoc: null,
  btnCopyIocSafe: null,
  resultCard: null,
  resultKind: null,
  resultIoc: null,
  resultVerdict: null,
  resultThreatDashboard: null,
  resultPeerSlots: null,
  resultProvenanceRail: null,
  resultCoverage: null,
  resultTrustHint: null,
  resultFreshnessL0: null,
  resultFootLinks: null,
  resultChart: null,
  resultChartRatio: null,
  resultChartBar: null,
  resultChartLegend: null,
  resultVtEmpty: null,
  resultVtFreshness: null,
  resultVtPill: null,
  resultVtInlineSummary: null,
  resultVtDetails: null,
  btnVtReanalyze: null,
  vtReanalyzeStatus: null,
  resultAbuseCard: null,
  resultAbusePill: null,
  resultAbuseInlineSummary: null,
  resultUrlscanCard: null,
  resultUsomCard: null,
  resultUsomPill: null,
  resultUsomInlineSummary: null,
  resultEngineBlock: null,
  resultEngineSummary: null,
  resultEngineList: null,
  resultRelBlock: null,
  resultRelCaption: null,
  resultRelError: null,
  resultRelList: null,
  resultMitreBlock: null,
  resultMitreError: null,
  resultMitreMeta: null,
  resultMitreList: null,
  resultSandboxBlock: null,
  resultSandboxList: null,
  resultSandboxDetails: null,
  resultDetailsBlock: null,
  resultDetailsEl: null,
  resultEngineDetails: null,
  resultRelDetails: null,
  resultMitreDetails: null,
  resultDetailsCollapsible: null,
  resultLiveAnnounce: null,
  resultHeroSubline: null,
  resultHeroTags: null,
  resultHeroChips: null,
  resultReputation: null,
  scanQuotaHint: null,
  scanPresetTip: null,
  scanLineCount: null,
  fileImportStatus: null,
  vtQuotaHint: null,
  copyToast: null,
  resultLink: null,
  resultAbuseBlock: null,
  resultUrlscanBlock: null,
  resultUsomBlock: null,
  errorMsg: null,
  noKeyHint: null,
  queueBadge: null,
  recentList: null,
  recentShowAll: null,
  recentEmpty: null,
  recentEmptyHint: null,
  batchEmptyHint: null,
  recentTabGeneral: null,
  recentTabBatch: null,
  recentPanelGeneral: null,
  recentPanelBatch: null,
  batchHistoryList: null,
  batchHistoryEmpty: null,
  fileIocList: null,
  tabScan: null,
  tabPage: null,
  tabNews: null,
  tabVulns: null,
  panelScan: null,
  panelPage: null,
  panelNews: null,
  panelVulns: null,
  btnNewsRefresh: null,
  newsActions: null,
  newsUpdatedAt: null,
  newsStatus: null,
  newsList: null,
  newsEmpty: null,
  newsSourceWrap: null,
  btnNewsSourceFilter: null,
  newsSourceFilter: null,
  newsSearchWrap: null,
  btnNewsSearch: null,
  newsSearch: null,
  newsCategoryFilters: null,
  newsEventCount: null,
  btnNewsClearFilters: null,
  characterSprite: null,
  mascotBubble: null,
  mascotHost: null,
};

/** URL'deki surface=sidepanel parametresine göre side panel CSS yüzeyini işaretler. */
export function detectSidepanelSurface(): void {
  if (new URLSearchParams(location.search).get('surface') === 'sidepanel') {
    document.documentElement.setAttribute('data-surface', 'sidepanel');
  }
}
/** Popup'un Chrome side panel yüzeyinde açılıp açılmadığını döndürür. */
export function isSidepanel(): boolean {
  return document.documentElement.getAttribute('data-surface') === 'sidepanel';
}
/** HTML şablonundaki popup öğelerini dom ref haritasına bağlar. */
export function bindDomRefs(): void {
  dom.input = document.getElementById('ioc-input') as HTMLTextAreaElement | null;
  dom.inputSurfaceCard = document.getElementById('input-surface-card');
  dom.btnCompactStop = document.getElementById('btn-compact-stop') as HTMLButtonElement | null;
  dom.btnRescan = document.getElementById('btn-rescan') as HTMLButtonElement | null;
  dom.btnErrorRescan = document.getElementById('btn-error-rescan') as HTMLButtonElement | null;
  dom.btnScanInputExpand = document.getElementById('btn-scan-input-expand') as HTMLButtonElement | null;
  dom.btnScanInputCollapse = document.getElementById('btn-scan-input-collapse') as HTMLButtonElement | null;
  dom.scanCompactPreview = document.getElementById('scan-compact-preview');
  dom.presetQuick = document.getElementById('preset-quick') as HTMLButtonElement | null;
  dom.presetDetailed = document.getElementById('preset-detailed') as HTMLButtonElement | null;
  dom.presetAnalyst = document.getElementById('preset-analyst') as HTMLButtonElement | null;
  dom.btnScan = document.getElementById('btn-scan') as HTMLButtonElement | null;
  dom.btnSingleStop = document.getElementById('btn-single-stop') as HTMLButtonElement | null;
  dom.btnFileAction = document.getElementById('btn-file-action') as HTMLButtonElement | null;
  dom.btnOptions = document.getElementById('btn-options') as HTMLButtonElement | null;
  dom.btnOptionsInline = document.getElementById('btn-options-inline') as HTMLButtonElement | null;
  dom.btnLangToggle = document.getElementById('btn-lang-toggle') as HTMLButtonElement | null;
  dom.langToggleLabel = document.getElementById('lang-toggle-label');
  dom.btnThemeToggle = document.getElementById('btn-theme-toggle') as HTMLButtonElement | null;
  dom.btnCopySummary = document.getElementById('btn-copy-summary') as HTMLButtonElement | null;
  dom.btnClearRecent = document.getElementById('btn-clear-recent') as HTMLButtonElement | null;
  dom.connStatus = document.getElementById('conn-status');
  dom.batchWrap = document.getElementById('batch-wrap');
  dom.btnBatchStop = document.getElementById('btn-batch-stop') as HTMLButtonElement | null;
  dom.btnBatchDownload = document.getElementById('btn-batch-download') as HTMLButtonElement | null;
  dom.batchProgressLabel = document.getElementById('batch-progress-label');
  dom.batchBarFill = document.getElementById('batch-bar-fill');
  dom.batchLinesEl = document.getElementById('batch-lines') as HTMLUListElement | null;
  dom.resultWrap = document.getElementById('result-wrap');
  dom.btnBatchBack = document.getElementById('btn-batch-back') as HTMLButtonElement | null;
  dom.btnCopyIoc = document.getElementById('btn-copy-ioc') as HTMLButtonElement | null;
  dom.btnCopyIocSafe = document.getElementById('btn-copy-ioc-safe') as HTMLButtonElement | null;
  dom.btnResultClose = document.getElementById('btn-result-close') as HTMLButtonElement | null;
  dom.resultCard = document.getElementById('result-card');
  dom.resultKind = document.getElementById('result-kind');
  dom.resultIoc = document.getElementById('result-ioc');
  dom.resultVerdict = document.getElementById('result-verdict');
  dom.resultPeerSlots = document.getElementById('result-peer-slots');
  dom.resultThreatDashboard = dom.resultPeerSlots;
  dom.resultCoverage = document.getElementById('result-coverage');
  dom.resultProvenanceRail = document.getElementById('result-provenance-rail');
  dom.resultTrustHint = null;
  dom.resultFreshnessL0 = document.getElementById('result-freshness-l0');
  dom.resultFootLinks = null;
  dom.resultChart = document.getElementById('result-chart');
  dom.resultChartRatio = document.getElementById('result-chart-ratio');
  dom.resultChartBar = document.getElementById('result-chart-bar');
  dom.resultChartLegend = document.getElementById('result-chart-legend');
  dom.resultVtEmpty = document.getElementById('result-vt-empty');
  dom.resultVtFreshness = document.getElementById('result-vt-freshness');
  dom.resultVtPill = document.getElementById('result-vt-pill');
  dom.resultVtInlineSummary = document.getElementById('result-vt-inline-summary');
  dom.resultVtDetails = document.getElementById('result-vt-details');
  dom.btnVtReanalyze = document.getElementById('btn-vt-reanalyze') as HTMLButtonElement | null;
  dom.vtReanalyzeStatus = document.getElementById('result-vt-reanalyze-status');
  dom.resultAbuseCard = document.getElementById('result-abuse-card');
  // Legacy collapsible pills removed from shell; peer-shell remounts detail hosts.
  dom.resultAbusePill = null;
  dom.resultAbuseInlineSummary = document.getElementById('result-abuse-inline-summary');
  dom.resultUrlscanCard = document.getElementById('result-urlscan-card');
  dom.resultUsomCard = document.getElementById('result-usom-card');
  dom.resultUsomPill = null;
  dom.resultUsomInlineSummary = document.getElementById('result-usom-inline-summary');
  dom.resultEngineBlock = document.getElementById('result-engine-block');
  dom.resultEngineSummary = document.getElementById('result-engine-summary');
  dom.resultEngineList = document.getElementById('result-engine-list') as HTMLUListElement | null;
  dom.resultRelBlock = document.getElementById('result-rel-block');
  dom.resultRelCaption = document.getElementById('result-rel-caption');
  dom.resultRelError = document.getElementById('result-rel-error');
  dom.resultRelList = document.getElementById('result-rel-list') as HTMLUListElement | null;
  dom.resultMitreBlock = document.getElementById('result-mitre-block');
  dom.resultMitreError = document.getElementById('result-mitre-error');
  dom.resultMitreMeta = document.getElementById('result-mitre-meta');
  dom.resultMitreList = document.getElementById('result-mitre-list') as HTMLUListElement | null;
  dom.resultSandboxBlock = document.getElementById('result-sandbox-block');
  dom.resultSandboxList = document.getElementById('result-sandbox-list') as HTMLUListElement | null;
  dom.resultSandboxDetails = document.getElementById('result-sandbox-details') as HTMLDetailsElement | null;
  dom.resultDetailsBlock = document.getElementById('result-details-block');
  dom.resultDetailsEl = document.getElementById('result-details');
  dom.resultEngineDetails = document.getElementById('result-engine-details') as HTMLDetailsElement | null;
  dom.resultRelDetails = document.getElementById('result-rel-details') as HTMLDetailsElement | null;
  dom.resultMitreDetails = document.getElementById('result-mitre-details') as HTMLDetailsElement | null;
  dom.resultDetailsCollapsible = document.getElementById('result-details-collapsible') as HTMLDetailsElement | null;
  dom.resultLiveAnnounce = document.getElementById('result-live-announce');
  dom.resultHeroSubline = document.getElementById('result-hero-subline');
  dom.resultHeroTags = document.getElementById('result-hero-tags');
  dom.resultHeroChips = document.getElementById('result-hero-chips');
  dom.resultReputation = document.getElementById('result-reputation');
  dom.scanQuotaHint = document.getElementById('scan-quota-hint');
  dom.scanPresetTip = document.getElementById('scan-preset-tip');
  dom.scanLineCount = document.getElementById('scan-line-count');
  dom.fileImportStatus = document.getElementById('file-import-status');
  dom.vtQuotaHint = null;
  dom.copyToast = document.getElementById('copy-toast');
  dom.resultLink = document.getElementById('result-link') as HTMLAnchorElement | null;
  dom.resultAbuseBlock = document.getElementById('result-abuse-block');
  dom.resultUrlscanBlock = document.getElementById('result-urlscan-block');
  dom.resultUsomBlock = document.getElementById('result-usom-block');
  dom.errorMsg = document.getElementById('error-msg');
  dom.noKeyHint = document.getElementById('no-key-hint');
  dom.queueBadge = document.getElementById('queue-badge');
  dom.recentList = document.getElementById('recent-list') as HTMLUListElement | null;
  dom.recentShowAll = document.getElementById('recent-show-all') as HTMLButtonElement | null;
  dom.recentEmpty = document.getElementById('recent-empty');
  dom.recentEmptyHint = document.getElementById('recent-empty-hint') as HTMLButtonElement | null;
  dom.batchEmptyHint = document.getElementById('batch-empty-hint') as HTMLButtonElement | null;
  dom.recentTabGeneral = document.getElementById('recent-tab-general') as HTMLButtonElement | null;
  dom.recentTabBatch = document.getElementById('recent-tab-batch') as HTMLButtonElement | null;
  dom.recentPanelGeneral = document.getElementById('recent-panel-general');
  dom.recentPanelBatch = document.getElementById('recent-panel-batch');
  dom.batchHistoryList = document.getElementById('batch-history-list') as HTMLUListElement | null;
  dom.batchHistoryEmpty = document.getElementById('batch-history-empty');
  dom.fileIocList = document.getElementById('file-ioc-list') as HTMLInputElement | null;
  dom.tabScan = document.getElementById('tab-scan') as HTMLButtonElement | null;
  dom.tabPage = document.getElementById('tab-page') as HTMLButtonElement | null;
  dom.tabNews = document.getElementById('tab-news') as HTMLButtonElement | null;
  dom.tabVulns = document.getElementById('tab-vulns') as HTMLButtonElement | null;
  dom.panelScan = document.getElementById('panel-scan');
  dom.panelPage = document.getElementById('panel-page');
  dom.panelNews = document.getElementById('panel-news');
  dom.panelVulns = document.getElementById('panel-vulns');
  dom.btnNewsRefresh = document.getElementById('btn-news-refresh') as HTMLButtonElement | null;
  dom.newsActions = document.getElementById('news-actions');
  dom.newsUpdatedAt = document.getElementById('news-updated-at');
  dom.newsStatus = document.getElementById('news-status');
  dom.newsList = document.getElementById('news-list') as HTMLUListElement | null;
  dom.newsEmpty = document.getElementById('news-empty');
  dom.newsSourceWrap = document.getElementById('news-source-wrap');
  dom.btnNewsSourceFilter = document.getElementById('btn-news-source-filter') as HTMLButtonElement | null;
  dom.newsSourceFilter = document.getElementById('news-source-filter') as HTMLSelectElement | null;
  dom.newsSearchWrap = document.getElementById('news-search-wrap');
  dom.btnNewsSearch = document.getElementById('btn-news-search') as HTMLButtonElement | null;
  dom.newsSearch = document.getElementById('news-search') as HTMLInputElement | null;
  dom.newsCategoryFilters = document.getElementById('news-category-filters');
  dom.newsEventCount = document.getElementById('news-event-count');
  dom.btnNewsClearFilters = document.getElementById('btn-news-clear-filters') as HTMLButtonElement | null;
  dom.characterSprite = document.querySelector('.Character_spritesheet');
  dom.mascotBubble = document.getElementById('mascot-bubble');
  dom.mascotHost = document.querySelector('.header-mascot');
}
