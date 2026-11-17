/**
 * @vitest-environment happy-dom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendToBackground = vi.fn();
const scheduleRepositionOpenPanelOnScroll = vi.fn();

vi.mock('@/content/send-to-background', () => ({
  sendToBackground: (...args: unknown[]) => sendToBackground(...args),
}));
vi.mock('@/content/panel/mount', () => ({
  scheduleRepositionOpenPanelOnScroll: () => scheduleRepositionOpenPanelOnScroll(),
}));

import { ensurePanelResizeHandle } from '@/content/panel/resize';
import { cs } from '@/content/state';

// DOM emulators cannot create trusted browser input. Exercise the registered
// handlers with a trusted event seam; the Chrome smoke test uses real input.
function mountHandle(panel: HTMLElement): { handle: HTMLButtonElement; dispatchTrusted: (type: string, event: Event) => void } {
  const add = vi.spyOn(HTMLElement.prototype, 'addEventListener');
  const handle = ensurePanelResizeHandle(panel, 'Resize scorecard');
  const listeners = new Map(add.mock.calls.map(([type, listener]) => [type, listener]));
  add.mockRestore();
  return { handle, dispatchTrusted: (type, event) => {
    const listener = listeners.get(type);
    const trusted = new Proxy(event, { get: (target, key) => key === 'isTrusted' ? true
      : typeof Reflect.get(target, key) === 'function' ? Reflect.get(target, key).bind(target) : Reflect.get(target, key) });
    if (typeof listener === 'function') listener.call(handle, trusted);
    else listener?.handleEvent(trusted);
  } };
}

describe('content panel resize handle', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    cs.contentPanelScale = 1;
    sendToBackground.mockReset();
    sendToBackground.mockResolvedValue({ ok: true });
    scheduleRepositionOpenPanelOnScroll.mockReset();
  });

  it('scales proportionally with pointer drag and persists on release', async () => {
    const panel = document.createElement('div');
    document.body.appendChild(panel);
    panel.getBoundingClientRect = () =>
      ({ width: 300, height: 200 } as DOMRect);
    const { handle, dispatchTrusted } = mountHandle(panel);
    handle.setPointerCapture = vi.fn();
    handle.hasPointerCapture = vi.fn(() => true);
    handle.releasePointerCapture = vi.fn();

    dispatchTrusted('pointerdown',
      new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 7, clientX: 100, clientY: 100 }),
    );
    dispatchTrusted('pointermove',
      new PointerEvent('pointermove', { bubbles: true, pointerId: 7, clientX: 160, clientY: 140 }),
    );
    dispatchTrusted('pointerup',
      new PointerEvent('pointerup', { bubbles: true, pointerId: 7, clientX: 160, clientY: 140 }),
    );
    await Promise.resolve();

    expect(cs.contentPanelScale).toBeGreaterThan(1);
    expect(panel.style.getPropertyValue('--vt-panel-scale')).toBe(String(cs.contentPanelScale));
    expect(sendToBackground).toHaveBeenCalledWith('SET_CONTENT_PANEL_SCALE', {
      scale: cs.contentPanelScale,
    });
    expect(scheduleRepositionOpenPanelOnScroll).toHaveBeenCalledOnce();
  });

  it('supports keyboard resizing through the same persisted setting', async () => {
    const panel = document.createElement('div');
    document.body.appendChild(panel);
    const { dispatchTrusted } = mountHandle(panel);

    dispatchTrusted('keydown', new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    await Promise.resolve();

    expect(cs.contentPanelScale).toBe(1.1);
    expect(sendToBackground).toHaveBeenCalledWith('SET_CONTENT_PANEL_SCALE', { scale: 1.1 });
  });

  it('rejects host-page synthetic pointer and keyboard input without writing settings', () => {
    const panel = document.createElement('div'); document.body.appendChild(panel);
    const handle = ensurePanelResizeHandle(panel, 'Resize scorecard');
    handle.setPointerCapture = vi.fn();
    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      handle.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 7, clientX: 500, clientY: 500 }));
    }
    expect(cs.contentPanelScale).toBe(1);
    expect(panel.hasAttribute('data-vt-resizing')).toBe(false);
    expect(sendToBackground).not.toHaveBeenCalled();
    expect(handle.setPointerCapture).not.toHaveBeenCalled();
  });
});
