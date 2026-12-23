import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { applyUiMode, refreshUiModeFromStorage } from './uimode';

const close = vi.fn(async () => {});

beforeEach(() => {
  fakeBrowser.reset();
  close.mockClear();
  vi.stubGlobal('chrome', {
    ...chrome,
    action: { setPopup: vi.fn(async () => {}) },
    windows: { getLastFocused: vi.fn(async () => ({ id: 1 })) },
    sidePanel: { setPanelBehavior: vi.fn(async () => {}), setOptions: vi.fn(async () => {}), close },
  });
});

it('leaves a hand-opened side panel alone when the worker starts again', async () => {
  await refreshUiModeFromStorage();
  expect(chrome.action.setPopup).toHaveBeenCalledWith({ popup: '/popup.html' });
  expect(close).not.toHaveBeenCalled();
});

it('closes the panel when the user switches to the popup', async () => {
  await applyUiMode('popup', { closePanel: true });
  expect(close).toHaveBeenCalledWith({ windowId: 1 });
});
