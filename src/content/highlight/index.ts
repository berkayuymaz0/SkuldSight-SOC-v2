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
  canAcceptMoreMarksNow,
  clearAllMarks,
  reclaimMarkBudget,
} from './marks';
export { markAtPoint, findMarkAtTextOffset, pointHitsMarkRect, resolveCaretToText } from './hit-test';
export {
  registerHoverChipListeners,
  disposeHoverChip,
  hideHoverChip,
  hideHoverChipIfMark,
  ensureHoverChip,
  refreshHoverChipIfShowing,
  isPointerOverChipAffordance,
} from './hover-chip';
