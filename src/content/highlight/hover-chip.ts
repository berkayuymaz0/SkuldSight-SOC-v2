// Single demand-driven hover chip for IoC marks (VT-style affordance).

import { mountIsolated, unmountIsolated } from '@/content/ui-root';
import { markAtPoint } from '@/content/highlight/hit-test';
import { showCachedOrScanPanel } from '@/content/inline-scan';
import { resetHoverChip } from '@/content/highlight/chip-reset';
import { t } from '@/i18n';
import { createContentBadgeIcon } from '@/shared/ui-icons';
import {
  HOVER_CHIP_ATTR,
  HOVER_CHIP_GRACE_MS,
  HOVER_CHIP_HIT_PAD_PX,
  cs,
  type ContentIocKind,
  type IocMark,
} from '@/content/state';

export { hideHoverChipIfMark } from '@/content/highlight/chip-reset';

let listenersBound = false;

function chipTitle(mark: IocMark): string {
  const vars: Record<string, string> = {};
  if (mark.kind === 'domain') {
    vars.host = mark.value;
    return t('domainBadgeButtonTitle', vars);
  }
  if (mark.kind === 'ip') {
    vars.ip = mark.value;
    return t('ipBadgeButtonTitle', vars);
  }
  if (mark.kind === 'url') {
    vars.url = mark.value;
    return t('urlBadgeButtonTitle', vars);
  }
  vars.hash = mark.value;
  return t('hashBadgeButtonTitle', vars);
}

function kindIcon(kind: ContentIocKind): string {
  return kind === 'file' ? 'file' : kind;
}

/** Ensure the singleton hover chip exists in the document. */
export function ensureHoverChip(): HTMLButtonElement {
  if (cs.hoverChip && cs.hoverChip.isConnected) {
    return cs.hoverChip;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute(HOVER_CHIP_ATTR, '1');
  btn.className = 'vt-ioc-chip';
  btn.hidden = true;
  btn.setAttribute('data-vt-theme', cs.contentTheme);
  btn.setAttribute('aria-label', t('scanIndicatorAriaLabel'));
  btn.addEventListener(
    'click',
    (ev) => {
      // Host pages can dispatch DOM events on this light-DOM button.
      if (!ev.isTrusted) return;
      ev.preventDefault();
      ev.stopPropagation();
      const mark = cs.hoverChipMark;
      if (!mark) {
        return;
      }
      hideHoverChip();
      showCachedOrScanPanel(mark);
    },
    true,
  );
  btn.addEventListener('pointerenter', () => {
    cancelHideChip();
  });
  btn.addEventListener('pointerleave', () => {
    scheduleHideChip();
  });
  // Closed shadow host: the page cannot read, restyle or rewrite the chip.
  mountIsolated(btn, HOVER_CHIP_ATTR);
  cs.hoverChip = btn;
  return btn;
}

function cancelHideChip(): void {
  if (cs.hoverChipHideTimer !== null) {
    window.clearTimeout(cs.hoverChipHideTimer);
    cs.hoverChipHideTimer = null;
  }
}

function scheduleHideChip(): void {
  cancelHideChip();
  cs.hoverChipHideTimer = window.setTimeout(() => {
    cs.hoverChipHideTimer = null;
    if (cs.hoverChip && !cs.hoverChip.hidden && cs.hoverChip.matches(':hover')) {
      return;
    }
    hideHoverChip();
  }, HOVER_CHIP_GRACE_MS);
}

/** Hide the hover chip immediately and cancel any pending show work. */
export function hideHoverChip(): void {
  resetHoverChip();
}

/**
 * True when the pointer is on/near the visible chip only.
 * Mark text hit-testing stays separate so IoC hover still opens the chip.
 */
export function isPointerOverChipAffordance(x: number, y: number): boolean {
  const chip = cs.hoverChip;
  if (!chip || chip.hidden) {
    return false;
  }
  const pad = HOVER_CHIP_HIT_PAD_PX;
  const chipRect = chip.getBoundingClientRect();
  return (
    x >= chipRect.left - pad &&
    x <= chipRect.right + pad &&
    y >= chipRect.top - pad &&
    y <= chipRect.bottom + pad
  );
}

function paintChip(mark: IocMark, pointer?: { x: number; y: number }): void {
  // The open panel already answers for its own IoC; any other one may be asked for.
  const shown = cs.domainPanel && !cs.domainPanel.hidden ? cs.panelAnchorMark : null;
  if (shown && shown.kind === mark.kind && shown.value === mark.value) {
    hideHoverChip();
    return;
  }
  const chip = ensureHoverChip();
  const title = chipTitle(mark);
  chip.setAttribute('data-vt-kind', mark.kind);
  chip.setAttribute('data-vt-state', mark.state);
  chip.setAttribute('data-vt-theme', cs.contentTheme);
  chip.title = title;
  chip.setAttribute('aria-label', title);
  chip.replaceChildren(createContentBadgeIcon(kindIcon(mark.kind)));
  cs.hoverChipMark = mark;
  chip.hidden = false;
  positionChipNearMark(mark, pointer);
}

/** Pick the client rect nearest to the pointer (or the first non-empty rect). */
function pickAnchorRect(
  rects: DOMRectList | ArrayLike<DOMRect>,
  pointer?: { x: number; y: number },
): DOMRect | null {
  let best: DOMRect | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < rects.length; i++) {
    const candidate = rects[i]!;
    if (candidate.width === 0 && candidate.height === 0) {
      continue;
    }
    if (!pointer) {
      return candidate;
    }
    const cx = Math.min(Math.max(pointer.x, candidate.left), candidate.right);
    const cy = Math.min(Math.max(pointer.y, candidate.top), candidate.bottom);
    const dx = pointer.x - cx;
    const dy = pointer.y - cy;
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

const CHIP_SIZE_PX = 22;

/** Above the end of the IoC (below it at the top edge), so text after it stays clickable. */
export function chipPosition(
  rect: Pick<DOMRect, 'top' | 'right' | 'bottom'>,
  viewportWidth: number,
): { left: number; top: number } {
  const pad = 4;
  const above = rect.top - CHIP_SIZE_PX;
  return {
    left: Math.max(pad, Math.min(rect.right, viewportWidth - pad) - CHIP_SIZE_PX),
    top: above >= pad ? above : rect.bottom,
  };
}

/** Place chip near the mark rect closest to the pointer. */
function positionChipNearMark(mark: IocMark, pointer?: { x: number; y: number }): void {
  const chip = ensureHoverChip();
  let rect: DOMRect | null = null;
  try {
    rect = pickAnchorRect(mark.range.getClientRects(), pointer);
  } catch {
    hideHoverChip();
    return;
  }
  if (!rect) {
    hideHoverChip();
    return;
  }
  const { left, top } = chipPosition(rect, window.innerWidth);
  chip.style.left = `${left}px`;
  chip.style.top = `${top}px`;
}

function processPointer(x: number, y: number): void {
  if (isPointerOverChipAffordance(x, y)) {
    cancelHideChip();
    return;
  }
  const mark = markAtPoint(x, y);
  if (!mark) {
    if (cs.hoverChipMark) {
      scheduleHideChip();
    }
    return;
  }
  cancelHideChip();
  if (cs.hoverChipMark === mark && cs.hoverChip && !cs.hoverChip.hidden) {
    positionChipNearMark(mark, { x, y });
    return;
  }
  paintChip(mark, { x, y });
}

function onPointerMove(ev: MouseEvent): void {
  if (!ev.isTrusted) return;
  if (!cs.contentIocBadgesEnabled || cs.contentIocChip === 'off' || cs.iocMarks.length === 0) {
    return;
  }
  // Keep chip while the pointer is on/near it (gap between mark text and button).
  if (isPointerOverChipAffordance(ev.clientX, ev.clientY)) {
    cancelHideChip();
    return;
  }
  const target = ev.target;
  if (target instanceof Element && target.closest(`[${HOVER_CHIP_ATTR}="1"]`)) {
    cancelHideChip();
    return;
  }
  // Marks under the panel are not what the pointer is on.
  if (target instanceof Element && target.closest('[data-vt-domain-panel]')) {
    if (cs.hoverChipMark) scheduleHideChip();
    return;
  }
  cs.hoverChipPendingPointer = { x: ev.clientX, y: ev.clientY };
  if (cs.hoverChipRafId !== null) {
    return;
  }
  cs.hoverChipRafId = window.requestAnimationFrame(() => {
    cs.hoverChipRafId = null;
    const point = cs.hoverChipPendingPointer;
    cs.hoverChipPendingPointer = null;
    if (!point) {
      return;
    }
    processPointer(point.x, point.y);
  });
}

/** Bind document listeners for hover chip (idempotent). Scroll hide is in observe. */
export function registerHoverChipListeners(): void {
  if (listenersBound) {
    return;
  }
  listenersBound = true;
  document.addEventListener('mousemove', onPointerMove, { passive: true });
}

/** Tear down chip DOM and timers. */
export function disposeHoverChip(): void {
  resetHoverChip();
  if (cs.hoverChip) {
    unmountIsolated(cs.hoverChip);
    cs.hoverChip = null;
  }
}

/** Refresh chip paint if it currently shows this mark (e.g. after verdict). */
export function refreshHoverChipIfShowing(kind: ContentIocKind, value: string): void {
  const mark = cs.hoverChipMark;
  if (!mark || mark.kind !== kind) {
    return;
  }
  if (kind === 'url' ? mark.value !== value : mark.value.toLowerCase() !== value.toLowerCase()) {
    return;
  }
  if (!cs.hoverChip || cs.hoverChip.hidden) {
    return;
  }
  paintChip(mark);
}
