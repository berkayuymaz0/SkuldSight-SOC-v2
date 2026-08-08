// Content-script highlight package exports.

export {
  supportsHighlightApi,
  ensureHighlights,
  disposeHighlights,
  type IocMarkState,
} from './registry';
export {
  addMark,
  removeMark,
  moveMarkState,
  moveMarksForValue,
  pruneDetachedMarks,
  pruneOffscreenMarks,
  removeMarksForTextNode,
  removeStaleMarksForTextNode,
  hasMarkForRange,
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
