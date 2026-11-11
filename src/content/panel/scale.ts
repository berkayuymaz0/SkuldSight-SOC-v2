// Sayfa içi skor kartı için saf ölçek hesapları ve DOM uygulaması.

import {
  normalizeContentPanelScale,
} from '@/shared/content-panel-scale';

export interface PanelScaleDragStart {
  pointerX: number;
  pointerY: number;
  renderedWidth: number;
  renderedHeight: number;
  scale: number;
}

/** Pointer hareketini panel köşegenine izdüşürerek tek, orantılı bir ölçeğe çevirir. */
export function panelScaleFromPointer(
  start: PanelScaleDragStart,
  pointerX: number,
  pointerY: number,
): number {
  const startScale = normalizeContentPanelScale(start.scale);
  const baseWidth = start.renderedWidth / startScale;
  const baseHeight = start.renderedHeight / startScale;
  const denominator = baseWidth * baseWidth + baseHeight * baseHeight;
  if (!Number.isFinite(denominator) || denominator <= 0) {
    return startScale;
  }
  const deltaX = pointerX - start.pointerX;
  const deltaY = pointerY - start.pointerY;
  const deltaScale = (deltaX * baseWidth + deltaY * baseHeight) / denominator;
  return normalizeContentPanelScale(startScale + deltaScale);
}

/** Ölçeği panelin CSS değişkenine uygular; tüm içerik aynı oranda büyür. */
export function applyPanelScale(panel: HTMLElement, value: unknown): number {
  const scale = normalizeContentPanelScale(value);
  panel.style.setProperty('--vt-panel-scale', String(scale));
  panel.dataset.vtPanelScale = String(scale);
  return scale;
}
