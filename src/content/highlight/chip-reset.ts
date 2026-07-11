// Shared hover-chip teardown helpers (no imports into marks/page-ioc graph).

import { cs, type IocMark } from '@/content/state';

/** Cancel hide timer, rAF, and pending pointer so a late frame cannot re-show the chip. */
export function cancelHoverChipWork(): void {
  if (cs.hoverChipHideTimer !== null) {
    window.clearTimeout(cs.hoverChipHideTimer);
    cs.hoverChipHideTimer = null;
  }
  if (cs.hoverChipRafId !== null) {
    window.cancelAnimationFrame(cs.hoverChipRafId);
    cs.hoverChipRafId = null;
  }
  cs.hoverChipPendingPointer = null;
}

/** Hide chip DOM and clear mark binding (timers/rAF included). */
export function resetHoverChip(): void {
  cancelHoverChipWork();
  cs.hoverChipMark = null;
  if (cs.hoverChip) {
    cs.hoverChip.hidden = true;
    cs.hoverChip.innerHTML = '';
  }
}

/** Hide chip only when it currently references this mark. */
export function hideHoverChipIfMark(mark: IocMark): void {
  if (cs.hoverChipMark === mark) {
    resetHoverChip();
  }
}
