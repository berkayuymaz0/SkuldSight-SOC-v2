/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ copy: vi.fn(async () => {}), toast: vi.fn(), set: vi.fn(async () => {}) }));
vi.mock('@/ui/popup/helpers', () => ({ copyToClipboard: mocks.copy, showCopyToast: mocks.toast }));
vi.mock('@/shared/storage-gateway', () => ({ storageGet: async () => ({}), storageSet: mocks.set }));
vi.mock('./copy-summary-ui', () => ({ buildPopupCopySummary: (_payload: unknown, profile: string) => `text:${profile}` }));
vi.mock('./siem-menu', () => ({ closeSiemMenu: vi.fn() }));

import { setLang } from '@/i18n';
import { popupState, type ScanResultPayload } from '@/ui/popup/state';
import { closeSummaryMenu, wireSummaryMenu } from './summary-menu';

const byId = (id: string) => document.getElementById(id)!;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  setLang('en');
  vi.clearAllMocks();
  popupState.copySummaryConfig = null;
  popupState.lastResultPayload = { ok: true, ioc: 'evil.com', iocKind: 'domain' } as ScanResultPayload;
  document.body.innerHTML = `<div id="summary-action"><button id="btn-copy-summary"></button>
    <button id="btn-summary-menu"></button></div><div id="summary-menu" hidden></div>`;
  wireSummaryMenu();
});

it('copies the last profile at once; the arrow offers the other one and remembers it', async () => {
  byId('btn-copy-summary').click();
  await settle();
  expect(mocks.copy).toHaveBeenLastCalledWith('text:triage');
  expect(mocks.set).not.toHaveBeenCalled();
  byId('btn-summary-menu').click();
  const [, report] = byId('summary-menu').querySelectorAll('button');
  expect(document.activeElement!.textContent).toContain('Triage');
  report!.click();
  await settle();
  expect(mocks.copy).toHaveBeenLastCalledWith('text:report');
  expect(byId('summary-menu').hidden).toBe(true);
  expect(mocks.set).toHaveBeenCalledOnce();
  byId('btn-copy-summary').click();
  await settle();
  expect(mocks.copy).toHaveBeenLastCalledWith('text:report');
});

it('closes with Escape and gives the focus back', () => {
  byId('btn-summary-menu').click();
  expect(closeSummaryMenu()).toBe(true);
  expect(document.activeElement).toBe(byId('btn-summary-menu'));
  expect(closeSummaryMenu()).toBe(false);
});
