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
  recentOpenRequestId: 0,
  batchUseAbuse: true,
  batchPort: null,
  singleScanPort: null,
  batchUserCancelled: false,
  vtReanalyzeStatusIocKey: '',
  scanPresets: getDefaultScanPresetsMap(),
};

const batch: BatchUiState = {
  lastBatchExportRows: [],
  lastBatchSummaryRows: [],
  lastBatchSourceLines: [],
  lastImportedFileName: '',
  activeRecentTab: 'general',
};

const feed: FeedUiState = {
  activeTab: 'scan',
  newsLoading: false,
  usomLoading: false,
  usomAddrLoading: false,
  lastNewsPayload: null,
  lastUsomPayload: null,
  lastUsomAddrResult: null,
  newsSourceValue: 'all',
  newsSearchValue: '',
  usomSearchValue: '',
  usomView: 'alerts',
  usomAddrQuery: '',
  usomAddrType: '',
  expandedUsomKey: '',
  usomDetailCache: {},
  newsReadMap: {},
  newsNewKeys: {},
  lastNewsFetchAt: 0,
  lastUsomFetchAt: 0,
};

const chrome: PopupChromeUiState = {
  copyToastTimer: null,
  scrollResultDelayTimer: null,
  characterTurnTimer: null,
  characterPauseTimer: null,
  lastMascotBubbleIndex: -1,
  nextBubbleKind: 'humor',
  nextTechnicalCategoryIndex: 0,
  copySummaryFields: null,
};

/** Popup modüllerinin paylaştığı birleşik durum nesnesi. */
export const popupState: PopupState = {
  ...scan,
  ...batch,
  ...feed,
  ...chrome,
};
