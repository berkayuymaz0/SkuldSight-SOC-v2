// Sonuç paneli barrel — kart render, tehdit bağlamı ve özet/kuyruk yardımcılarını dışa aktarır.

export {
  buildPopupCopySummary,
  closeResult,
  consumePendingContextScan,
  isNewContextResult,
  dismissScanResultView,
  forgetPinnedResult,
  leaveBatchLineDetail,
  resetScanPanelOnOpen,
  showPendingContextScan,
  startQueuePoll,
  stopQueuePoll,
  updateQueueBadge,
} from './copy-summary-ui';
export {
  handleVtReanalyzeClick,
  renderResult,
  setPivotScanHandler,
} from './render-card';
export {
  abuseErrorMessage,
  threatLabelFromLevel,
} from './threat';
