// Popup ve side panel mount — DOM ref'leri, storage hydrate, sekme geçişleri ve event dinleyicileri.

import { lang, setLang, t } from '@/i18n';
import { STORAGE_KEYS } from '@/shared/core';
import { storageGet } from '@/shared/storage-gateway';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary';
import {
  loadNews,
  loadNewsSourceFilterPrefs,
  pruneNewsReadMap,
  enqueueNewsReadMapPersist,
  renderNews,
  setActiveTab,
  normalizePopupActiveTab,
  wireNewsSearch,
  wireNewsCategoryFilters,
  applyNewsSourceFilterPrefs,
  invalidateNewsSourceFilterCache,
} from '@/ui/popup/feeds';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import {
  consumePendingContextScan,
  handleVtReanalyzeClick,
  renderResult,
  resetScanPanelOnOpen,
  buildPopupCopySummary,
  updateQueueBadge,
} from '@/ui/popup/result';
import {
  closeResultAndCancel,
  downloadBatchCsv,
  expandScanInput,
  loadBatchHistoryList,
  loadRecentList,
  runScan,
  setActiveRecentTab,
  setFileActionMode,
  stopBatchScan,
  stopSingleScan,
  syncFileActionButtonLabel,
  wireScanFileInput,
} from '@/ui/popup/scan';
import {
  bindDomRefs,
  CONTEXT_SCAN_RESULT_KEY,
  COPY_SUMMARY_CONFIG_KEY,
  COPY_SUMMARY_FIELDS_KEY,
  detectSidepanelSurface,
  dom,
  NEWS_READ_MAP_KEY,
  POPUP_ACTIVE_TAB_KEY,
  SCAN_PRESET_KEY,
  SCAN_PRESETS_KEY,
  type ScanResultPayload,
  VT_NEWS_CACHE_KEY,
  VT_NEWS_FETCHED_AT_KEY,
  popupState,
} from '@/ui/popup/state';
import {
  applyPopupLang,
  applyPresetMap,
  applyScanPreset,
  checkKeyAndHint,
  collapseScanInput,
  copyToClipboard,
  ensureScanInputExpandedAndFocus,
  hideError,
  openOptions,
  refreshMascotBubbleText,
  runAutoConnectionTest,
  sendToBackground,
  setFileImportStatus,
  setPopupTheme,
  setUiLang,
  showCopyToast,
  syncLangToggleLabel,
  updateScanQuotaHint,
} from '@/ui/popup/helpers';
import { hydrateUiIcons } from '@/shared/ui-icons';
import { invalidateVtStatusCache } from '@/ui/popup/helpers/vt-status-cache';

/** Feed sekmelerinde visibilitychange ile yeniden yükleme arası minimum süre. */
const FEED_VISIBILITY_REFETCH_MS = 60_000;
let popupEventListenersBound = false;

function shouldRefetchFeedOnVisible(lastFetchAt: number): boolean {
  return !lastFetchAt || Date.now() - lastFetchAt >= FEED_VISIBILITY_REFETCH_MS;
}
/** Kayıtlı dil, tema, tarama preset'i ve bekleyen sayfa-içi taramayı storage'dan yükler. */
async function initLangAndUi(): Promise<void> {
  const data = await storageGet([
    'vtUiLang',
    SCAN_PRESETS_KEY,
    'vtPopupTheme',
    NEWS_READ_MAP_KEY,
    POPUP_ACTIVE_TAB_KEY,
    SCAN_PRESET_KEY,
    CONTEXT_SCAN_RESULT_KEY,
    COPY_SUMMARY_CONFIG_KEY,
    COPY_SUMMARY_FIELDS_KEY,
    STORAGE_KEYS.batchUseAbuse,
  ]);

  const v = data.vtUiLang === 'tr' ? 'tr' : 'en';
  setLang(v);
  document.documentElement.lang = v;
  syncLangToggleLabel();
  applyPresetMap(data[SCAN_PRESETS_KEY]);
  const savedPreset = typeof data[SCAN_PRESET_KEY] === 'string' ? data[SCAN_PRESET_KEY] : '';
  if (savedPreset === 'quick' || savedPreset === 'detailed' || savedPreset === 'analyst') {
    applyScanPreset(savedPreset, false);
  } else {
    applyScanPreset('quick', false);
  }
  const loadedReadMap = pruneNewsReadMap(
    (data[NEWS_READ_MAP_KEY] as Record<string, boolean>) || {},
  );
  Object.assign(popupState.newsReadMap, loadedReadMap);
  const rawReadMap = data[NEWS_READ_MAP_KEY] as Record<string, boolean> | undefined;
  if (rawReadMap && Object.keys(rawReadMap).length > Object.keys(loadedReadMap).length) {
    enqueueNewsReadMapPersist();
  }
  const savedTab = normalizePopupActiveTab(data[POPUP_ACTIVE_TAB_KEY]);
  const pendingRow = data[CONTEXT_SCAN_RESULT_KEY] as
    | { payload?: ScanResultPayload; ts?: number }
    | undefined;
  popupState.copySummaryConfig = resolveCopySummaryConfigFromStorage(data as Record<string, unknown>);
  popupState.batchUseAbuse = data[STORAGE_KEYS.batchUseAbuse] !== false;
  setPopupTheme(data.vtPopupTheme === 'light' ? 'light' : 'dark', false);
  resetScanPanelOnOpen();
  setFileActionMode('load');
  await applyPopupLang();
  syncFileActionButtonLabel();
  await updateQueueBadge();
  if (pendingRow?.payload) {
    setActiveTab('scan', false);
    consumePendingContextScan(pendingRow);
  } else {
    setActiveTab(savedTab, false);
  }
  // Post-paint: VT connection must not block first input focus.
  void runAutoConnectionTest();
  // News prefs only needed when opening the news tab (or already on it).
  if (popupState.activeTab === 'news') {
    void loadNewsSourceFilterPrefs();
  }
}
/** Tarama, sekme, haber feed'leri ve storage değişikliklerini handler'lara bağlar. */
function wireEventListeners(): void {
  if (popupEventListenersBound) {
    return;
  }
  popupEventListenersBound = true;
  dom.input?.addEventListener('input', () => {
    hideError();
    setFileImportStatus(null);
    void updateScanQuotaHint();
  });

  [
    { node: dom.presetQuick, name: 'quick' },
    { node: dom.presetDetailed, name: 'detailed' },
    { node: dom.presetAnalyst, name: 'analyst' },
  ].forEach((preset) => {
    preset.node?.addEventListener('click', () => applyScanPreset(preset.name));
  });

  dom.btnScanInputExpand?.addEventListener('click', expandScanInput);
  dom.btnScanInputCollapse?.addEventListener('click', () => collapseScanInput());
  dom.btnScan?.addEventListener('click', runScan);
  dom.btnBatchStop?.addEventListener('click', stopBatchScan);
  dom.btnSingleStop?.addEventListener('click', stopSingleScan);
  dom.input?.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runScan();
    }
  });
  dom.btnOptions?.addEventListener('click', () => openOptions());
  dom.btnOptionsInline?.addEventListener('click', () => openOptions());
  dom.btnResultClose?.addEventListener('click', closeResultAndCancel);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) {
      return;
    }
    if (!dom.resultWrap || dom.resultWrap.hidden) {
      return;
    }
    e.preventDefault();
    expandScanInput();
  });
  dom.btnLangToggle?.addEventListener('click', () => void setUiLang(lang() === 'tr' ? 'en' : 'tr', true));
  // Peer shell her render'da yeniden kurulur — reanalyze delegation.
  dom.resultPeerSlots?.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    const reanalyze = target?.closest?.('#btn-vt-reanalyze') as HTMLButtonElement | null;
    if (!reanalyze || reanalyze.hidden || reanalyze.disabled) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    void handleVtReanalyzeClick();
  });
  // Kart footer — global özet; peer detayındaki rapor linkinden ayrı.
  dom.btnCopySummary?.addEventListener('click', () => {
    if (!popupState.lastResultPayload?.ioc) {
      showCopyToast(t('copySummaryFailed'));
      return;
    }
    const text = buildPopupCopySummary(popupState.lastResultPayload);
    if (!String(text || '').trim()) {
      showCopyToast(t('copySummaryEmpty'));
      return;
    }
    void copyToClipboard(text)
      .then(() => {
        const profile = popupState.copySummaryConfig?.activeProfile || 'triage';
        const profileLabel =
          profile === 'report' ? t('optCopyProfileReport') : t('optCopyProfileTriage');
        showCopyToast(t('copySummaryDoneProfile', { profile: profileLabel }));
      })
      .catch((err) => {
        logPopupError('popup:copySummary', err);
        showCopyToast(t('copySummaryFailed'));
      });
  });
  dom.btnClearRecent?.addEventListener('click', () => {
    const section = popupState.activeRecentTab;
    const title =
      section === 'batch' ? t('recentConfirmClearBatchTitle') : t('recentConfirmClearGeneralTitle');
    const body =
      section === 'batch' ? t('recentConfirmClearBatchBody') : t('recentConfirmClearGeneralBody');
    if (!window.confirm(`${title}\n\n${body}`)) {
      return;
    }
    void sendToBackground('CLEAR_HISTORY_SECTION', { section })
      .then(() =>
        section === 'batch'
          ? loadBatchHistoryList({ force: true })
          : loadRecentList({ force: true }),
      )
      .catch((err) => {
        logPopupError('popup:clearHistory', err);
        showCopyToast(t('toastErrHistoryClear'));
      });
  });
  dom.btnBatchDownload?.addEventListener('click', downloadBatchCsv);
  dom.btnThemeToggle?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    setPopupTheme(next, true);
  });

  [
    { node: dom.tabScan, name: 'scan' },
    { node: dom.tabNews, name: 'news' },
  ].forEach((tab) => {
    tab.node?.addEventListener('click', () => setActiveTab(tab.name));
  });
  dom.recentTabGeneral?.addEventListener('click', () => setActiveRecentTab('general'));
  dom.recentTabBatch?.addEventListener('click', () => setActiveRecentTab('batch'));
  const recentTablist = dom.recentTabGeneral?.closest('[role="tablist"]');
  recentTablist?.addEventListener('keydown', (e) => {
    const key = (e as KeyboardEvent).key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') {
      return;
    }
    e.preventDefault();
    const tabs = [dom.recentTabGeneral, dom.recentTabBatch].filter(Boolean) as HTMLButtonElement[];
    if (!tabs.length) {
      return;
    }
    const currentIdx = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
    let nextIdx = currentIdx < 0 ? 0 : currentIdx;
    if (key === 'ArrowRight') nextIdx = (currentIdx + 1) % tabs.length;
    else if (key === 'ArrowLeft') nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
    else if (key === 'Home') nextIdx = 0;
    else if (key === 'End') nextIdx = tabs.length - 1;
    const next = tabs[nextIdx]?.dataset.tab === 'batch' ? 'batch' : 'general';
    setActiveRecentTab(next);
    tabs[nextIdx]?.focus();
  });
  dom.recentEmptyHint?.addEventListener('click', () => {
    ensureScanInputExpandedAndFocus('input');
  });
  dom.batchEmptyHint?.addEventListener('click', () => {
    ensureScanInputExpandedAndFocus('file');
  });
  dom.btnNewsRefresh?.addEventListener('click', () => void loadNews(true));

  wireNewsSearch();
  wireNewsCategoryFilters();

  if (dom.mascotHost && dom.mascotBubble) {
    refreshMascotBubbleText();
    dom.mascotHost.addEventListener('mouseenter', refreshMascotBubbleText);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    // Prefer savedAt / vaultEpoch — never depend on raw vtApiKey newValue (ADR-012).
    if (
      area === 'local' &&
      (changes.vtApiKeySavedAt ||
        changes[STORAGE_KEYS.vaultEpoch] ||
        changes.abuseipdbApiKeySavedAt ||
        changes.urlscanApiKeySavedAt ||
        changes.otxApiKeySavedAt ||
        changes.abusechApiKeySavedAt)
    ) {
      invalidateVtStatusCache();
      void checkKeyAndHint();
      void runAutoConnectionTest(true);
    }
    if (area === 'local' && changes[STORAGE_KEYS.apiKeyTtlDays]) {
      invalidateVtStatusCache();
      void checkKeyAndHint();
    }
    if (area === 'local' && changes.vtRecentHistory) {
      void loadRecentList({ force: true });
    }
    if (area === 'local' && changes.vtBatchHistory) {
      void loadBatchHistoryList({ force: true });
    }
    if (area === 'local' && changes.vtUiLang) {
      const next = changes.vtUiLang.newValue === 'tr' ? 'tr' : 'en';
      setLang(next);
      document.documentElement.lang = next;
      syncLangToggleLabel();
      void applyPopupLang()
        .then(async () => {
          syncFileActionButtonLabel();
          invalidateNewsSourceFilterCache();
          await updateQueueBadge();
          if (popupState.lastResultPayload && (!dom.batchWrap || dom.batchWrap.hidden)) {
            renderResult(popupState.lastResultPayload, { preserveScroll: true });
          }
          if (popupState.lastNewsPayload) {
            renderNews(popupState.lastNewsPayload);
          }
          await loadBatchHistoryList({ force: true });
          await loadRecentList({ force: true });
        })
        .catch((err) => {
          // i18n refresh failed — keep prior labels until next storage event.
          logPopupError('popup:applyPopupLang', err);
        });
    }
    if (area === 'local' && changes.vtPopupTheme) {
      setPopupTheme(changes.vtPopupTheme.newValue === 'light' ? 'light' : 'dark', false);
    }
    if (
      area === 'local' &&
      (changes[COPY_SUMMARY_CONFIG_KEY] || changes[COPY_SUMMARY_FIELDS_KEY])
    ) {
      void storageGet([COPY_SUMMARY_CONFIG_KEY, COPY_SUMMARY_FIELDS_KEY])
        .then((data) => {
          popupState.copySummaryConfig = resolveCopySummaryConfigFromStorage(
            data as Record<string, unknown>,
          );
        })
        .catch((err) => {
          logPopupError('popup:copySummaryStorage', err);
        });
    }
    if (area === 'local' && changes[SCAN_PRESETS_KEY]) {
      applyPresetMap(changes[SCAN_PRESETS_KEY].newValue);
    }
    if (area === 'local' && changes[SCAN_PRESET_KEY]) {
      const nextPreset = changes[SCAN_PRESET_KEY].newValue;
      if (nextPreset === 'quick' || nextPreset === 'detailed' || nextPreset === 'analyst') {
        applyScanPreset(nextPreset, false);
      }
    }
    const batchUseAbuseChange = changes[STORAGE_KEYS.batchUseAbuse];
    if (area === 'local' && batchUseAbuseChange) {
      popupState.batchUseAbuse = batchUseAbuseChange.newValue !== false;
    }
    if (area === 'local' && changes[STORAGE_KEYS.newsSourcePrefs]) {
      const newsSourcePrefsChange = changes[STORAGE_KEYS.newsSourcePrefs];
      if (newsSourcePrefsChange) {
        applyNewsSourceFilterPrefs(newsSourcePrefsChange.newValue);
      }
      // Options owns REFRESH_NEWS after prefs save; soft GET coalesces with that fetch.
      if (popupState.activeTab === 'news') {
        void loadNews(false);
      }
    }
    if (area === 'local' && changes[CONTEXT_SCAN_RESULT_KEY]) {
      const row = changes[CONTEXT_SCAN_RESULT_KEY].newValue as
        | { payload?: ScanResultPayload; ts?: number }
        | undefined;
      if (row?.payload) {
        setActiveTab('scan', false);
        consumePendingContextScan(row);
      }
    }
    if (
      area === 'local' &&
      document.visibilityState === 'visible' &&
      popupState.activeTab === 'news' &&
      !popupState.newsLoading &&
      shouldRefetchFeedOnVisible(popupState.lastNewsFetchAt) &&
      (changes[VT_NEWS_CACHE_KEY] || changes[VT_NEWS_FETCHED_AT_KEY])
    ) {
      void loadNews(false);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (dom.connStatus?.classList.contains('conn-status-bad')) {
        void runAutoConnectionTest(true);
      }
      void updateQueueBadge();
      // Side panel stays alive — force refresh on become-visible.
      void loadRecentList({ force: true });
      void loadBatchHistoryList({ force: true });
      if (popupState.activeTab === 'news' && shouldRefetchFeedOnVisible(popupState.lastNewsFetchAt)) {
        void loadNews(false);
      }
    }
  });
}
/** Popup açılışında yüzey algılama, DOM bağlama, dinleyiciler ve ilk listeleri kurar. */
export async function mountPopup(): Promise<void> {
  detectSidepanelSurface();
  bindDomRefs();
  hydrateUiIcons();
  wireScanFileInput();
  wireEventListeners();
  await initLangAndUi();
  setFileActionMode('load');
  setActiveRecentTab('general');
  ensureScanInputExpandedAndFocus('input');
  // History must not block first paint / input focus.
  void Promise.all([loadRecentList({ force: true }), loadBatchHistoryList({ force: true })]);
}
