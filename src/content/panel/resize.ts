// Sayfa içi skor kartının pointer/klavye ile orantılı yeniden boyutlandırılması.

import { sendToBackground } from '@/content/send-to-background';
import { cs } from '@/content/state';
import { normalizeContentPanelScale } from '@/shared/content-panel-scale';

import { scheduleRepositionOpenPanelOnScroll } from './mount';
import { applyPanelScale, panelScaleFromPointer, type PanelScaleDragStart } from './scale';

const PANEL_SCALE_KEYBOARD_STEP = 0.1;

function persistPanelScale(scale: number): void {
  void sendToBackground<{ ok?: boolean }>('SET_CONTENT_PANEL_SCALE', { scale })
    .then((response) => {
      if (!response?.ok) {
        throw new Error('panel_scale_not_saved');
      }
    })
    .catch((err) => {
      console.error('[SkuldSight:content:panelScalePersist]', err);
    });
}

function updatePanelScale(panel: HTMLElement, value: unknown): number {
  const scale = applyPanelScale(panel, value);
  cs.contentPanelScale = scale;
  return scale;
}

/** Render'lar arasında korunabilen sağ-alt resize tutamacını oluşturur ve bağlar. */
export function ensurePanelResizeHandle(panel: HTMLElement, label: string): HTMLButtonElement {
  const existing = panel.querySelector<HTMLButtonElement>('[data-vt-panel-resize="1"]');
  if (existing) {
    existing.title = label;
    existing.setAttribute('aria-label', label);
    return existing;
  }

  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'vt-domain-panel-resize';
  handle.setAttribute('data-vt-panel-resize', '1');
  handle.setAttribute('aria-label', label);
  handle.title = label;

  let activePointerId: number | null = null;
  let dragStart: PanelScaleDragStart | null = null;

  const finishPointerResize = (event: PointerEvent): void => {
    if (!event.isTrusted) return;
    if (activePointerId === null || event.pointerId !== activePointerId) {
      return;
    }
    const pointerId = activePointerId;
    activePointerId = null;
    dragStart = null;
    panel.removeAttribute('data-vt-resizing');
    try {
      if (handle.hasPointerCapture(pointerId)) {
        handle.releasePointerCapture(pointerId);
      }
    } catch {
      // Pointer capture may already be released by the browser.
    }
    persistPanelScale(cs.contentPanelScale);
    scheduleRepositionOpenPanelOnScroll();
  };

  handle.addEventListener('pointerdown', (event) => {
    if (!event.isTrusted || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const rect = panel.getBoundingClientRect();
    activePointerId = event.pointerId;
    dragStart = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      renderedWidth: rect.width,
      renderedHeight: rect.height,
      scale: cs.contentPanelScale,
    };
    panel.setAttribute('data-vt-resizing', '1');
    handle.setPointerCapture(event.pointerId);
  });

  handle.addEventListener('pointermove', (event) => {
    if (!event.isTrusted) return;
    if (activePointerId === null || event.pointerId !== activePointerId || !dragStart) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    updatePanelScale(panel, panelScaleFromPointer(dragStart, event.clientX, event.clientY));
  });

  handle.addEventListener('pointerup', finishPointerResize);
  handle.addEventListener('pointercancel', finishPointerResize);
  handle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });

  handle.addEventListener('keydown', (event) => {
    if (!event.isTrusted) return;
    let direction = 0;
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      direction = 1;
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      direction = -1;
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const scale = updatePanelScale(
      panel,
      normalizeContentPanelScale(cs.contentPanelScale + direction * PANEL_SCALE_KEYBOARD_STEP),
    );
    persistPanelScale(scale);
    scheduleRepositionOpenPanelOnScroll();
  });

  panel.appendChild(handle);
  return handle;
}
