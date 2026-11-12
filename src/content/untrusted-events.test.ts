/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cs } from './state';

const mocks = vi.hoisted(() => ({ scan: vi.fn(), send: vi.fn(), copy: vi.fn() }));
vi.mock('./inline-scan', () => ({ showCachedOrScanPanel: mocks.scan }));
vi.mock('./send-to-background', () => ({ sendToBackground: mocks.send }));
import { ensureHoverChip } from './highlight/hover-chip';
import { attachPanelHandlers } from './panel/events';

beforeEach(() => {
  vi.clearAllMocks(); document.body.replaceChildren(); cs.hoverChip?.remove();
  cs.hoverChip = null;
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: mocks.copy }, configurable: true });
});

describe('host-page synthetic events', () => {
  it('cannot launch an API-backed scan with button.click or dispatchEvent', () => {
    cs.hoverChipMark = { kind: 'domain', value: 'example.com' } as typeof cs.hoverChipMark;
    const chip = ensureHoverChip();
    chip.click(); chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  it('cannot open the extension UI or copy a result from page script', () => {
    const panel = document.createElement('div'); cs.domainPanel = panel;
    const open = document.createElement('button'); open.dataset.vtOpenUi = '1';
    const copy = document.createElement('button'); copy.dataset.vtCopySummary = '1';
    panel.append(open, copy); document.body.append(panel);
    cs.panelLastScanResult = { ok: true, ioc: 'example.com' };
    attachPanelHandlers('example.com');
    open.click(); copy.click();
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.copy).not.toHaveBeenCalled();
  });
});
