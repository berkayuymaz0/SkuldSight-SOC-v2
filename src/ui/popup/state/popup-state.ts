import type {
  BatchUiState,
  FeedUiState,
  PopupChromeUiState,
  PopupState,
  ScanUiState,
} from './types';

import { getDefaultScanPresetsMap } from '@/shared/presets';

const scan: ScanUiState = {
  queueTimer: null,
  lastResultPayload: null,
  singleScanTimer: null,
  singleScanTimerSessionId: 0,
  scanSessionId: 0,
  inputHasDraft: false,
  batchUseAbuse: true,
  batchPort: null,
  singleScanPort: null,
  batchUserCancelled: false,
  singleUserCancelled: false,
  vtReanalyzeStatusIocKey: '',
  scanPresets: getDefaultScanPresetsMap(),
  vtKeyReady: true,
};

const batch: BatchUiState = {
  lastBatchExportRows: [],
  lastBatchSummaryRows: [],
  lastBatchSourceLines: [],
  batchRunId: '',
  batchDuplicates: 0,
  batchDetailOpen: false,
  lastImportedFileName: '',
  lastImportedLinesKey: '',
  activeRecentTab: 'general',
};

const feed: FeedUiState = {
  activeTab: 'scan',
  newsLoading: false,
  lastNewsPayload: null,
  newsSourceValue: 'all',
  newsCategoryValue: 'all',
  newsSearchValue: '',
  newsReadMap: {},
  newsNewKeys: {},
  lastNewsFetchAt: 0,
};

const chrome: PopupChromeUiState = {
  copyToastTimer: null,
  scrollResultDelayTimer: null,
  characterTurnTimer: null,
  characterPauseTimer: null,
  lastMascotBubbleIndex: -1,
  nextBubbleKind: 'humor',
  nextTechnicalCategoryIndex: 0,
  copySummaryConfig: null,
};

/** Popup modüllerinin paylaştığı birleşik durum nesnesi. */
export const popupState: PopupState = {
  ...scan,
  ...batch,
  ...feed,
  ...chrome,
};
