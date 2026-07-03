// Popup ve side panel mount — DOM ref'leri, storage hydrate, sekme geçişleri ve event dinleyicileri.

import { lang, setLang, t } from '@/i18n';
import { STORAGE_KEYS } from '@/shared/core';
import { storageGet } from '@/shared/storage-gateway';
import { normalizeCopySummaryFields } from '@/shared/ioc';
import { loadNews, loadNewsSourceFilterPrefs, loadUsom, renderNews, renderUsom, setActiveTab, wireNewsSearch, applyNewsSourceFilterPrefs, invalidateNewsSourceFilterCache, searchUsomAddressesUi, setUsomView, syncUsomViewUi } from '@/ui/popup/feeds';
import {
  closeResult,
  consumePendingContextScan,
  handleVtReanalyzeClick,
  renderResult,
  resetScanPanelOnOpen,
  buildSummaryLine,
  updateQueueBadge,
} from '@/ui/popup/result';
import {
  downloadBatchCsv,
  expandScanInput,
  loadBatchHistoryList,
  loadRecentList,
  runScan,
  setActiveRecentTab,
  setFileActionMode,
  stopBatchScan,
  syncFileActionButtonLabel,
  wireScanFileInput,
} from '@/ui/popup/scan';
import {
  bindDomRefs,
  CONTEXT_SCAN_RESULT_KEY,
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
  VT_USOM_CACHE_KEY,
  VT_USOM_FETCHED_AT_KEY,
  popupState,
} from '@/ui/popup/state';
import {
  applyPopupLang,
  applyPresetMap,
  applyScanPreset,
  checkKeyAndHint,
  copyToClipboard,
  openOptions,
  refreshMascotBubbleText,
  runAutoConnectionTest,
  sendToBackground,
  setPopupTheme,
  setUiLang,
  showCopyToast,
  syncLangToggleLabel,
  updateScanQuotaHint,
} from '@/ui/popup/ui-helpers';
import { hydrateUiIcons } from '@/shared/ui-icons';
import { invalidateVtStatusCache } from '@/ui/popup/helpers/vt-status-cache';
import { getHeimdallEnabled, setHeimdallEnabled } from '@/ui/popup/result/threat/render-context';
import { backfillCustomVerdictOnPayload, isHeimdallEnabled } from '@/shared/heimdall';

/** Feed sekmelerinde visibilitychange ile yeniden yükleme arası minimum süre. */
const FEED_VISIBILITY_REFETCH_MS = 60_000;

function shouldRefetchFeedOnVisible(lastFetchAt: number): boolean {
  return !lastFetchAt || Date.now() - lastFetchAt >= FEED_VISIBILITY_REFETCH_MS;
}

function applyHeimdallSettingFromStorage(enabled: boolean): void {
  setHeimdallEnabled(enabled);
  if (enabled && popupState.lastResultPayload?.ok) {
    backfillCustomVerdictOnPayload(popupState.lastResultPayload);
  }
  if (popupState.lastResultPayload) {
    renderResult(popupState.lastResultPayload, { preserveScroll: true });
  }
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
    COPY_SUMMARY_FIELDS_KEY,
    'vtBatchUseAbuse',
    STORAGE_KEYS.heimdallEnabled,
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
  Object.assign(popupState.newsReadMap, (data[NEWS_READ_MAP_KEY] as Record<string, boolean>) || {});
  const savedTab =
    data[POPUP_ACTIVE_TAB_KEY] === 'news' ? 'news' : data[POPUP_ACTIVE_TAB_KEY] === 'usom' ? 'usom' : 'scan';
  const pendingRow = data[CONTEXT_SCAN_RESULT_KEY] as { payload?: ScanResultPayload } | undefined;
  popupState.copySummaryFields = normalizeCopySummaryFields(data[COPY_SUMMARY_FIELDS_KEY]);
  setHeimdallEnabled(isHeimdallEnabled(data[STORAGE_KEYS.heimdallEnabled]));
  popupState.batchUseAbuse = data.vtBatchUseAbuse !== false;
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
  await runAutoConnectionTest();
  await loadNewsSourceFilterPrefs();
}
/** Tarama, sekme, haber/USOM feed'leri ve storage değişikliklerini handler'lara bağlar. */
function wireEventListeners(): void {
  dom.input?.addEventListener('input', () => void updateScanQuotaHint());

  [
    { node: dom.presetQuick, name: 'quick' },
    { node: dom.presetDetailed, name: 'detailed' },
    { node: dom.presetAnalyst, name: 'analyst' },
  ].forEach((preset) => {
    preset.node?.addEventListener('click', () => applyScanPreset(preset.name));
  });

  dom.btnScanInputExpand?.addEventListener('click', expandScanInput);
  dom.btnScan?.addEventListener('click', runScan);
  dom.btnBatchStop?.addEventListener('click', stopBatchScan);
  dom.input?.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runScan();
    }
  });
  dom.btnOptions?.addEventListener('click', () => openOptions());
  dom.btnOptionsInline?.addEventListener('click', () => openOptions());
  dom.btnResultClose?.addEventListener('click', closeResult);
  dom.btnLangToggle?.addEventListener('click', () => void setUiLang(lang() === 'tr' ? 'en' : 'tr', true));
  dom.btnVtReanalyze?.addEventListener('click', () => void handleVtReanalyzeClick());
  dom.btnCopySummary?.addEventListener('click', () => {
    if (!popupState.lastResultPayload?.ioc) {
      return;
    }
    void copyToClipboard(buildSummaryLine(popupState.lastResultPayload))
      .then(() => showCopyToast(t('copySummaryDone')))
      .catch(() => showCopyToast(t('copySummaryFailed')));
  });
  dom.btnClearRecent?.addEventListener('click', () => {
    void sendToBackground('CLEAR_HISTORY_SECTION', { section: popupState.activeRecentTab })
      .then(() => (popupState.activeRecentTab === 'batch' ? loadBatchHistoryList() : loadRecentList()))
      .catch(() => undefined);
  });
  dom.btnBatchDownload?.addEventListener('click', downloadBatchCsv);
  dom.btnThemeToggle?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    setPopupTheme(next, true);
  });

  [
    { node: dom.tabScan, name: 'scan' },
    { node: dom.tabNews, name: 'news' },
    { node: dom.tabUsom, name: 'usom' },
  ].forEach((tab) => {
    tab.node?.addEventListener('click', () => setActiveTab(tab.name));
  });
  dom.recentTabGeneral?.addEventListener('click', () => setActiveRecentTab('general'));
  dom.recentTabBatch?.addEventListener('click', () => setActiveRecentTab('batch'));
  dom.btnNewsRefresh?.addEventListener('click', () => void loadNews(true));
  dom.btnUsomRefresh?.addEventListener('click', () => void loadUsom(true));

  syncUsomViewUi();
  dom.usomSegAlerts?.addEventListener('click', () => {
    setUsomView('alerts');
    void loadUsom(false);
  });
  dom.usomSegAddresses?.addEventListener('click', () => setUsomView('addresses'));
  dom.btnUsomAddrSearch?.addEventListener('click', () => void searchUsomAddressesUi());

  wireNewsSearch();

  let usomSearchDebounce: number | null = null;
  dom.usomSearch?.addEventListener('input', () => {
    popupState.usomSearchValue = String(dom.usomSearch?.value || '');
    if (usomSearchDebounce !== null) {
      window.clearTimeout(usomSearchDebounce);
    }
    usomSearchDebounce = window.setTimeout(() => {
      usomSearchDebounce = null;
      if (popupState.lastUsomPayload) {
        renderUsom(popupState.lastUsomPayload);
      }
    }, 120);
  });

  dom.usomAddrSearch?.addEventListener('input', () => {
    popupState.usomAddrQuery = String(dom.usomAddrSearch?.value || '');
  });
  dom.usomAddrSearch?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      popupState.usomAddrQuery = String(dom.usomAddrSearch?.value || '');
      void searchUsomAddressesUi();
    }
  });
  dom.usomAddrType?.addEventListener('change', () => {
    const val = String(dom.usomAddrType?.value || '');
    popupState.usomAddrType =
      val === 'domain' || val === 'url' || val === 'ip' || val === 'ip6' || val === 'ip6net' ? val : '';
  });

  if (dom.mascotHost && dom.mascotBubble) {
    refreshMascotBubbleText();
    dom.mascotHost.addEventListener('mouseenter', refreshMascotBubbleText);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.vtApiKey || changes.vtApiKeySavedAt)) {
      invalidateVtStatusCache();
      void checkKeyAndHint();
      void runAutoConnectionTest(true);
    }
    if (area === 'local' && changes.vtRecentHistory) {
      void loadRecentList();
    }
    if (area === 'local' && changes.vtBatchHistory) {
      void loadBatchHistoryList();
    }
    if (area === 'local' && changes.vtUiLang) {
      const next = changes.vtUiLang.newValue === 'tr' ? 'tr' : 'en';
      setLang(next);
      document.documentElement.lang = next;
      syncLangToggleLabel();
      void applyPopupLang().then(async () => {
        syncFileActionButtonLabel();
        invalidateNewsSourceFilterCache();
        await updateQueueBadge();
        if (popupState.lastResultPayload && (!dom.batchWrap || dom.batchWrap.hidden)) {
          renderResult(popupState.lastResultPayload, { preserveScroll: true });
        }
        if (popupState.lastNewsPayload) {
          renderNews(popupState.lastNewsPayload);
        }
        await loadBatchHistoryList();
        await loadRecentList();
      });
    }
    if (area === 'local' && changes.vtPopupTheme) {
      setPopupTheme(changes.vtPopupTheme.newValue === 'light' ? 'light' : 'dark', false);
    }
    if (area === 'local' && changes[COPY_SUMMARY_FIELDS_KEY]) {
      popupState.copySummaryFields = normalizeCopySummaryFields(changes[COPY_SUMMARY_FIELDS_KEY].newValue);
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
    if (area === 'local' && changes.vtBatchUseAbuse) {
      popupState.batchUseAbuse = changes.vtBatchUseAbuse.newValue !== false;
    }
    if (area === 'local' && changes[STORAGE_KEYS.heimdallEnabled]) {
      const heimdallChange = changes[STORAGE_KEYS.heimdallEnabled];
      if (heimdallChange) {
        applyHeimdallSettingFromStorage(isHeimdallEnabled(heimdallChange.newValue));
      }
    }
    if (area === 'local' && changes[STORAGE_KEYS.newsSourcePrefs]) {
      const newsSourcePrefsChange = changes[STORAGE_KEYS.newsSourcePrefs];
      if (newsSourcePrefsChange) {
        applyNewsSourceFilterPrefs(newsSourcePrefsChange.newValue);
      }
      if (popupState.activeTab === 'news') {
        void loadNews(true);
      }
    }
    if (area === 'local' && changes[CONTEXT_SCAN_RESULT_KEY]) {
      const row = changes[CONTEXT_SCAN_RESULT_KEY].newValue as { payload?: ScanResultPayload } | undefined;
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
    if (
      area === 'local' &&
      document.visibilityState === 'visible' &&
      popupState.activeTab === 'usom' &&
      !popupState.usomLoading &&
      shouldRefetchFeedOnVisible(popupState.lastUsomFetchAt) &&
      (changes[VT_USOM_CACHE_KEY] || changes[VT_USOM_FETCHED_AT_KEY])
    ) {
      void loadUsom(false);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (dom.connStatus?.classList.contains('conn-status-bad')) {
        void runAutoConnectionTest(true);
      }
      void updateQueueBadge();
      void loadRecentList();
      void loadBatchHistoryList();
      void storageGet([STORAGE_KEYS.heimdallEnabled]).then((data) => {
        const nextEnabled = isHeimdallEnabled(data[STORAGE_KEYS.heimdallEnabled]);
        if (nextEnabled !== getHeimdallEnabled()) {
          applyHeimdallSettingFromStorage(nextEnabled);
        }
      });
      if (popupState.activeTab === 'news' && shouldRefetchFeedOnVisible(popupState.lastNewsFetchAt)) {
        void loadNews(false);
      }
      if (popupState.activeTab === 'usom' && shouldRefetchFeedOnVisible(popupState.lastUsomFetchAt)) {
        void loadUsom(false);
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
  await loadRecentList();
  await loadBatchHistoryList();
  setActiveRecentTab('general');
  dom.input?.focus();
}
