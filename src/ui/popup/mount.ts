// Popup ve side panel mount — DOM ref'leri, storage hydrate, sekme geçişleri ve event dinleyicileri.

import { resolveUiLang, setLang, t } from '@/i18n';
import { STORAGE_KEYS } from '@/shared/core';
import { storageGet } from '@/shared/storage-gateway';
import { OPEN_NEWS_KEY, OPEN_VULN_KEY } from '@/shared/storage-keys';
import { isCve } from '@/shared/vulns';
import { resolveCopySummaryConfigFromStorage } from '@/shared/summary';
import {
  loadNews,
  loadNewsSourceFilterPrefs,
  pruneNewsReadMap,
  enqueueNewsReadMapPersist,
  renderNews,
  setActiveTab,
  setNewsRenderedHandler,
  setVulnTabHandler,
  normalizePopupActiveTab,
  wireNewsSearch,
  wireNewsCategoryFilters,
  applyNewsReadMapFromStorage,
  applyNewsSourceFilterPrefs,
  endNewsVisit,
  invalidateNewsSourceFilterCache,
} from '@/ui/popup/feeds';
import { logPopupError } from '@/ui/popup/helpers/safe-log';
import {
  consumePendingContextScan,
  isNewContextResult,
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
  handleEscape,
  loadBatchHistoryList,
  loadRecentList,
  refreshRelativeTimes,
  toggleRecentExpanded,
  repaintBatchLines,
  repaintPageCollect,
  runScan,
  setActiveRecentTab,
  setFileActionMode,
  stopBatchScan,
  stopSingleScan,
  syncFileActionButtonLabel,
  wirePageCollect,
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
  offeredRescan,
  openOptions,
  refreshMascotBubbleText,
  repaintScanMessages,
  runAutoConnectionTest,
  sendToBackground,
  setFileImportStatus,
  setPopupTheme,
  showCopyToast,
  syncLangToggleLabel,
  toggleUiLang,
  updateScanQuotaHint,
} from '@/ui/popup/helpers';
import { refreshNoteBlock } from '@/ui/popup/result/note-block';
import { closeSiemMenu, paintSiemTrigger, wireSiemMenu } from '@/ui/popup/result/siem-menu';
import { closeSummaryMenu, wireSummaryMenu } from '@/ui/popup/result/summary-menu';
import { refreshNoteMarks } from '@/ui/popup/note-marks';
import { closeVulnView, mountVulns, openVulnTab, repaintVulns } from '@/ui/popup/vulns';
import { paintNewsBadges, refreshNewsBadges } from '@/ui/popup/vulns/news-badges';
import { showVulnTab } from '@/ui/popup/vulns/show';
import { defangIoc } from '@/core/ioc/defang';
import { normalizeIocInput } from '@/shared/core';
import { readScanDraft, saveScanDraft } from '@/shared/scan/input-draft';
import { hydrateUiIcons } from '@/shared/ui-icons';
import { updateScanCompactPreview } from '@/ui/popup/helpers/scan-form';
import { closeBatchLineDetail } from '@/ui/popup/scan/batch-line-detail';
import { retryFailedBatchLines, scanValues } from '@/ui/popup/scan/single-scan';
import { invalidateVtStatusCache } from '@/ui/popup/helpers/vt-status-cache';

/** Feed sekmelerinde visibilitychange ile yeniden yükleme arası minimum süre. */
const FEED_VISIBILITY_REFETCH_MS = 60_000;
let popupEventListenersBound = false;
/** The click that focused the field places a caret after the focus event. */
let keepSelection = false;

function shouldRefetchFeedOnVisible(lastFetchAt: number): boolean {
  return !lastFetchAt || Date.now() - lastFetchAt >= FEED_VISIBILITY_REFETCH_MS;
}
/** Older than this, the click that asked for it was answered another way. */
const OPEN_VULN_MAX_AGE_MS = 60_000;

/** A Heimdal notification or a right-clicked CVE: opens it once, on the first surface that sees it. */
function consumeOpenVuln(raw: unknown): boolean {
  const request = raw as { cve?: unknown; ts?: unknown } | undefined;
  if (!request || Date.now() - Number(request.ts) > OPEN_VULN_MAX_AGE_MS) {
    return false;
  }
  void chrome.storage.session.remove(OPEN_VULN_KEY).catch((err) => logPopupError('popup:openVuln', err));
  showVulnTab(isCve(request.cve) ? request.cve : '');
  return true;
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

  const v = resolveUiLang(data.vtUiLang);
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
  refreshMascotBubbleText();
  syncFileActionButtonLabel();
  await updateQueueBadge();
  if (pendingRow?.payload) {
    setActiveTab('scan', false);
    consumePendingContextScan(pendingRow);
  } else {
    setActiveTab(savedTab, false);
  }
  const openRequest = await chrome.storage.session.get(OPEN_VULN_KEY).catch(() => ({} as Record<string, unknown>));
  consumeOpenVuln(openRequest[OPEN_VULN_KEY]);
  const draft = await readScanDraft().catch(() => '');
  if (draft && normalizeIocInput(draft) === pendingRow?.payload?.ioc) {
    // Its result is on screen: the popup had closed before the first answer came.
    void saveScanDraft('').catch((err) => logPopupError('popup:draftClear', err));
  } else if (draft && dom.input) {
    dom.input.value = draft;
    popupState.inputHasDraft = true;
    updateScanCompactPreview();
    void updateScanQuotaHint();
  }
  // Post-paint: VT connection must not block first input focus.
  void runAutoConnectionTest();
  // News prefs only needed when opening the news tab (or already on it).
  if (popupState.activeTab === 'news') {
    void loadNewsSourceFilterPrefs();
  }
}
/** Ok, Home ve End ile sekme değiştirir; odak seçilen sekmeye geçer. */
function wireTablistKeys(
  refs: Array<HTMLButtonElement | null>,
  select: (tab: HTMLButtonElement) => void,
): void {
  const tabs = refs.filter((tab): tab is HTMLButtonElement => !!tab);
  tabs[0]?.closest('[role="tablist"]')?.addEventListener('keydown', (e) => {
    const current = Math.max(0, tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'));
    const next = {
      ArrowRight: (current + 1) % tabs.length,
      ArrowLeft: (current - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[(e as KeyboardEvent).key];
    const tab = next === undefined ? undefined : tabs[next];
    if (!tab) return;
    e.preventDefault();
    select(tab);
    tab.focus();
  });
}

function copyShownIoc(safe: boolean): void {
  const payload = popupState.lastResultPayload;
  if (!payload?.ioc) return;
  const text = safe ? defangIoc(payload.ioc, payload.iocKind ?? '') : payload.ioc;
  void copyToClipboard(text)
    .then(() => showCopyToast(t('copyIocDone', { value: text.length > 48 ? `${text.slice(0, 45)}…` : text })))
    .catch((err) => {
      logPopupError('popup:copyIoc', err);
      showCopyToast(t('copySummaryFailed'));
    });
}

/** "Just now" must not stay on screen for hours in a side panel. */
const RELATIVE_TIME_REFRESH_MS = 60_000;

/** Tarama, sekme, haber feed'leri ve storage değişikliklerini handler'lara bağlar. */
function wireEventListeners(): void {
  if (popupEventListenersBound) {
    return;
  }
  popupEventListenersBound = true;
  wireSiemMenu();
  wireSummaryMenu();
  dom.input?.addEventListener('input', () => {
    popupState.inputHasDraft = !!dom.input?.value.trim();
    hideError();
    setFileImportStatus(null);
    void updateScanQuotaHint();
    void saveScanDraft(dom.input?.value ?? '').catch((err) => logPopupError('popup:draftSave', err));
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
  dom.btnCompactStop?.addEventListener('click', stopSingleScan);
  dom.btnRescan?.addEventListener('click', () => {
    const ioc = popupState.lastResultPayload?.ioc;
    if (ioc) {
      scanValues([ioc]);
    }
  });
  dom.btnErrorRescan?.addEventListener('click', () => {
    scanValues([offeredRescan()].filter(Boolean));
  });
  // The scanned IoC is still in the field: select it, so a paste replaces it. Never a draft.
  dom.input?.addEventListener('focus', () => {
    if (dom.input?.value && !popupState.inputHasDraft) {
      dom.input.select();
      keepSelection = true;
    }
  });
  dom.input?.addEventListener('mouseup', (e) => {
    if (keepSelection && dom.input && dom.input.selectionStart === dom.input.selectionEnd) {
      e.preventDefault();
      dom.input.select();
    }
    keepSelection = false;
  });
  dom.input?.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runScan();
    }
  });
  dom.btnOptions?.addEventListener('click', () => openOptions());
  dom.btnOptionsInline?.addEventListener('click', () => openOptions(`integrations/${dom.noKeyHint?.dataset.tab || 'vt'}`));
  dom.btnResultClose?.addEventListener('click', closeResultAndCancel);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && (closeSiemMenu() || closeSummaryMenu() || handleEscape() ||
      (popupState.activeTab === 'vulns' && closeVulnView()))) {
      e.preventDefault();
    }
  });
  dom.btnBatchBack?.addEventListener('click', closeBatchLineDetail);
  dom.btnCopyIoc?.addEventListener('click', () => copyShownIoc(false));
  dom.btnCopyIocSafe?.addEventListener('click', () => copyShownIoc(true));
  dom.btnLangToggle?.addEventListener('click', () => {
    void toggleUiLang().catch((err) => {
      logPopupError('popup:langSave', err);
      showCopyToast(t('toastErrLanguageSave'));
    });
  });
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
  dom.recentShowAll?.addEventListener('click', toggleRecentExpanded);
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
  document.getElementById('btn-batch-retry')?.addEventListener('click', retryFailedBatchLines);
  dom.btnThemeToggle?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    setPopupTheme(next, true);
  });

  [
    { node: dom.tabScan, name: 'scan' },
    { node: dom.tabPage, name: 'page' },
    { node: dom.tabNews, name: 'news' },
    { node: dom.tabVulns, name: 'vulns' },
  ].forEach((tab) => {
    tab.node?.addEventListener('click', () => setActiveTab(tab.name));
  });
  wireTablistKeys([dom.tabScan, dom.tabPage, dom.tabNews, dom.tabVulns], (tab) => setActiveTab(tab.dataset.tab ?? 'scan'));
  dom.recentTabGeneral?.addEventListener('click', () => setActiveRecentTab('general'));
  dom.recentTabBatch?.addEventListener('click', () => setActiveRecentTab('batch'));
  wireTablistKeys([dom.recentTabGeneral, dom.recentTabBatch], (tab) =>
    setActiveRecentTab(tab.dataset.tab === 'batch' ? 'batch' : 'general'),
  );
  dom.recentEmptyHint?.addEventListener('click', () => {
    ensureScanInputExpandedAndFocus('input');
  });
  dom.batchEmptyHint?.addEventListener('click', () => {
    ensureScanInputExpandedAndFocus('file');
  });
  document.getElementById('btn-news-sources')?.addEventListener('click', () => openOptions('news-sources'));
  dom.btnNewsRefresh?.addEventListener('click', () => void loadNews(true));

  wireNewsSearch();
  wireNewsCategoryFilters();

  if (dom.mascotHost && dom.mascotBubble) {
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
    if (area === 'local' && changes[STORAGE_KEYS.vtUsername]) {
      invalidateVtStatusCache();
      void runAutoConnectionTest(true);
    }
    if (area === 'local' && changes[STORAGE_KEYS.annotations]) {
      refreshNoteBlock();
      refreshNoteMarks();
    }
    if (area === 'local' && changes.vtRecentHistory) {
      void loadRecentList({ force: true });
    }
    if (area === 'local' && changes.vtBatchHistory) {
      void loadBatchHistoryList({ force: true });
    }
    if (area === 'local' && changes.vtUiLang) {
      const next = resolveUiLang(changes.vtUiLang.newValue);
      setLang(next);
      document.documentElement.lang = next;
      syncLangToggleLabel();
      void applyPopupLang()
        .then(async () => {
          syncFileActionButtonLabel();
          invalidateNewsSourceFilterCache();
          await updateQueueBadge();
          refreshMascotBubbleText();
          repaintScanMessages();
          repaintBatchLines();
          repaintPageCollect();
          repaintVulns();
          paintSiemTrigger();
          // A card hidden behind an error or the batch list must not come back.
          if (popupState.lastResultPayload && dom.batchWrap?.hidden && !dom.resultWrap?.hidden) {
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
    if (area === 'session' && changes[OPEN_NEWS_KEY]?.newValue && popupState.activeTab !== 'news') {
      setActiveTab('news');
    }
    if (area === 'session' && changes[OPEN_VULN_KEY]?.newValue) {
      consumeOpenVuln(changes[OPEN_VULN_KEY].newValue);
    }
    if (area === 'local' && changes[STORAGE_KEYS.vulnPrefs]) {
      void refreshNewsBadges();
    }
    if (area === 'local' && changes[NEWS_READ_MAP_KEY]) {
      applyNewsReadMapFromStorage(changes[NEWS_READ_MAP_KEY].newValue);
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
        | { payload?: ScanResultPayload; ts?: number; refreshed?: boolean }
        | undefined;
      if (row?.payload && !row.refreshed) {
        if (isNewContextResult(row.payload)) {
          setActiveTab('scan', false);
        }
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

  window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshRelativeTimes();
  }, RELATIVE_TIME_REFRESH_MS);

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
    } else {
      endNewsVisit();
    }
  });
}
/** Popup açılışında yüzey algılama, DOM bağlama, dinleyiciler ve ilk listeleri kurar. */
export async function mountPopup(): Promise<void> {
  detectSidepanelSurface();
  bindDomRefs();
  hydrateUiIcons();
  wireScanFileInput();
  wirePageCollect();
  mountVulns();
  setVulnTabHandler(() => void openVulnTab());
  setNewsRenderedHandler((rows, feed) => void paintNewsBadges(rows, feed));
  wireEventListeners();
  await initLangAndUi();
  setFileActionMode('load');
  setActiveRecentTab('general');
  ensureScanInputExpandedAndFocus('input');
  // The unread count shows on the tab whichever tab is open.
  if (popupState.activeTab !== 'vulns') {
    void openVulnTab();
  }
  // History must not block first paint / input focus.
  void Promise.all([loadRecentList({ force: true }), loadBatchHistoryList({ force: true })]);
}
