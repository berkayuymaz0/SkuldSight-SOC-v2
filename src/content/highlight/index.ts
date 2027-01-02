// Content-script highlight package exports.

export {
  supportsHighlightApi,
  ensureHighlights,
  disposeHighlights,
  type IocMarkState,
} from './registry';
export {
  addMark,
  createRangeForParts,
  markParts,
  marksForTextNode,
  unscannedState,
  removeMarksBulk,
  removeMark,
  moveMarkState,
  moveMarksForValue,
  pruneDetachedMarks,
  pruneOffscreenMarks,
  removeMarksForTextNode,
  hasAnyMarkForTextNode,
  canAcceptMoreMarksNow,
  ensureMarkBudget,
  findIndexedMarkAtOffset,
  clearAllMarks,
  resetAllMarkStatesToPending,
  reclaimMarkBudget,
} from './marks';
export {
  markAtPoint,
  findMarkAtTextOffset,
  pointHitsMarkRect,
  resolveCaretToText,
  isMarkTopmostAtPoint,
} from './hit-test';
export {
  registerHoverChipListeners,
  disposeHoverChip,
  hideHoverChip,
  hideHoverChipIfMark,
  ensureHoverChip,
  refreshHoverChipIfShowing,
  isPointerOverChipAffordance,
} from './hover-chip';
