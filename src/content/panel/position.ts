// Pure panel placement math — unit-tested without DOM layout.

interface PanelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface PanelSize {
  width: number;
  height: number;
}

interface ViewportSize {
  width: number;
  height: number;
}

interface PanelPositionInput {
  anchor: PanelBox;
  panel: PanelSize;
  viewport: ViewportSize;
  pad?: number;
  gap?: number;
}

const DEFAULT_PANEL_PAD_PX = 8;
const DEFAULT_PANEL_GAP_PX = 6;

/** Prefer below the anchor; flip above and clamp within the viewport. */
export function computePanelPosition(input: PanelPositionInput): { left: number; top: number } {
  const pad = input.pad ?? DEFAULT_PANEL_PAD_PX;
  const gap = input.gap ?? DEFAULT_PANEL_GAP_PX;
  const { anchor, panel, viewport } = input;

  let left = anchor.left;
  let top = anchor.bottom + gap;

  if (left + panel.width > viewport.width - pad) {
    left = viewport.width - panel.width - pad;
  }
  if (left < pad) {
    left = pad;
  }

  if (top + panel.height > viewport.height - pad) {
    top = anchor.top - panel.height - gap;
  }
  if (top < pad) {
    top = pad;
  }
  if (top + panel.height > viewport.height - pad) {
    top = Math.max(pad, viewport.height - panel.height - pad);
  }

  return { left, top };
}
