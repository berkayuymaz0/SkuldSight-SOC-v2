// Sağ tık taraması: seçimden IOC bulma, menü modu, yan panel ve bildirim akışı.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const scan = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ ok: true })));
vi.mock('@/services/scan', () => ({
  ContextFull: {},
  policyToOptions: () => ({}),
  handleScanInputStreaming: scan,
}));

import { contextNotificationWindowId } from '@/services/notifications';
import {
  notifyContextMenuScanOutcome,
  openContextScanPanel,
  openSkuldSightUi,
  refreshSettingsFromStorage,
  UI_MODE_KEY,
} from '@/services/settings/uimode';
import { localStorage } from '@/services/storage';
import type { ScanPayload } from '@/shared/scan/legacy-payload';

import {
  ensureContextMenu,
  registerContextMenuHandler,
  registerContextNotificationClick,
  resolveSelection,
} from './context-menu';

type Click = (info: { selectionText?: string; menuItemId: string }, tab?: { windowId: number }) => void;

const notes: { id: string; title: string; message: string }[] = [];
const menuOps: string[] = [];
const panelOpen = vi.fn(async (_opts: { windowId: number }) => undefined);
const popupOpen = vi.fn(async () => undefined);
let click: Click;
let clickNote: (id: string) => void;

function payload(level: string, cards: unknown[]): ScanPayload {
  return {
    ok: true, ioc: '1.2.3.4', iocKind: 'ip', threatLevel: level,
    presentation: { ok: true, ioc: '1.2.3.4', iocKind: 'ip', aggregateThreat: level, cards },
  } as unknown as ScanPayload;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(async () => {
  fakeBrowser.reset();
  vi.clearAllMocks();
  notes.length = 0;
  menuOps.length = 0;
  Object.assign(chrome, {
    contextMenus: {
      removeAll: (done: () => void) => { menuOps.push('remove'); setTimeout(done, 1); },
      create: (item: { id: string }, done: () => void) => { menuOps.push(item.id); done(); },
      onClicked: { addListener: (fn: Click) => { click = fn; } },
    },
    notifications: {
      create: (id: string, o: { title: string; message: string }) => {
        notes.push({ id, title: o.title, message: o.message });
      },
      clear: vi.fn(async () => true),
      onClicked: { addListener: (fn: typeof clickNote) => { clickNote = fn; } },
    },
    sidePanel: { open: panelOpen },
    action: { openPopup: popupOpen },
  });
  openContextScanPanel(false);
  await refreshSettingsFromStorage();
  registerContextMenuHandler();
  registerContextNotificationClick();
});

describe('resolveSelection', () => {
  it.each([
    ['evil.com.', 'evil.com'],
    ['(8.8.8.8)', '8.8.8.8'],
    ['IP: 8.8.8.8', '8.8.8.8'],
    ['Visit evil.com now', 'evil.com'],
    ['evil.com ve tekrar evil.com', 'evil.com'],
  ])('finds the single IOC in %s', (text, input) => {
    expect(resolveSelection(text)).toEqual({ kind: 'scan', input });
  });

  it('keeps an exact IOC and text without any IOC unchanged', () => {
    expect(resolveSelection('evil[.]com')).toEqual({ kind: 'scan', input: 'evil[.]com' });
    expect(resolveSelection('merhaba')).toEqual({ kind: 'scan', input: 'merhaba' });
  });

  it('refuses to choose between two IOCs', () => {
    expect(resolveSelection('8.8.8.8 1.1.1.1')).toEqual({ kind: 'multiple' });
  });
});

describe('a CVE in the selection', () => {
  it.each(['CVE-2024-3400', 'See cve-2024-3400 for details'])('opens in the Heimdal tab instead of a scan: %s', async (text) => {
    expect(resolveSelection(text)).toEqual({ kind: 'cve', cve: 'CVE-2024-3400' });
    click({ selectionText: text, menuItemId: 'vt-check-ioc-panel' }, { windowId: 3 });
    await flush();
    expect(panelOpen).toHaveBeenCalledWith({ windowId: 3 });
    expect(scan).not.toHaveBeenCalled();
    expect((await fakeBrowser.storage.session.get('skuldsightOpenVuln')).skuldsightOpenVuln).toMatchObject({ cve: 'CVE-2024-3400' });
    expect((await fakeBrowser.storage.local.get('vtPopupActiveTab')).vtPopupActiveTab).toBe('vulns');
  });

  it('opens the popup when that is the active surface', async () => {
    click({ selectionText: 'CVE-2024-3400', menuItemId: 'vt-check-ioc' }, { windowId: 3 });
    await flush();
    expect(popupOpen).toHaveBeenCalledOnce();
  });

  it('gives way to an IOC, and does not choose between two CVEs', () => {
    expect(resolveSelection('CVE-2024-3400 seen from 8.8.8.8')).toEqual({ kind: 'scan', input: '8.8.8.8' });
    expect(resolveSelection('CVE-2024-3400 CVE-2021-44228')).toEqual({ kind: 'multiple' });
  });
});

describe('a Heimdal notification', () => {
  it.each([
    ['skuldsight-vuln-7-CVE-2026-1111-1700000000000', 'CVE-2026-1111'],
    ['skuldsight-vuln-7--1700000000000', ''],
  ])('%s opens the tab', async (id, cve) => {
    clickNote(id);
    await flush();
    expect(popupOpen).toHaveBeenCalledOnce();
    expect((await fakeBrowser.storage.session.get('skuldsightOpenVuln')).skuldsightOpenVuln).toMatchObject({ cve });
  });
});

describe('context menu', () => {
  it('sends nothing for several IOCs and explains why', async () => {
    click({ selectionText: '8.8.8.8 1.1.1.1', menuItemId: 'vt-check-ioc' }, { windowId: 3 });
    await flush();
    expect(scan).not.toHaveBeenCalled();
    expect(notes).toHaveLength(1);
    const row = await localStorage.getItem('vtContextScanResult' as never) as { payload: unknown } | null;
    expect(row?.payload).toMatchObject({ ok: false, errorKey: 'errorMultipleIocs' });
  });

  it('serializes overlapping rebuilds and carries the UI mode in the item id', async () => {
    void ensureContextMenu();
    await ensureContextMenu();
    expect(menuOps).toEqual(['remove', 'vt-check-ioc', 'remove', 'vt-check-ioc']);
    await chrome.storage.local.set({ [UI_MODE_KEY]: 'sidepanel' });
    menuOps.length = 0;
    await ensureContextMenu();
    expect(menuOps.at(-1)).toBe('vt-check-ioc-panel');
  });

  it('opens the panel inside the click and then stays quiet', async () => {
    click({ selectionText: '8.8.8.8', menuItemId: 'vt-check-ioc-panel' }, { windowId: 3 });
    expect(panelOpen).toHaveBeenCalledWith({ windowId: 3 });
    await notifyContextMenuScanOutcome(payload('malicious', []));
    expect(notes).toEqual([]);
  });

  it('falls back to a notification when the panel is refused', async () => {
    panelOpen.mockRejectedValueOnce(new Error('user gesture'));
    click({ selectionText: '8.8.8.8', menuItemId: 'vt-check-ioc-panel' }, { windowId: 3 });
    await notifyContextMenuScanOutcome(payload('malicious', []));
    expect(notes).toHaveLength(1);
  });
});

describe('context notification', () => {
  it('names the IOC and the overall verdict, not only the VirusTotal counts', async () => {
    await notifyContextMenuScanOutcome(payload('malicious', [
      { id: 'vt', status: 'ok', detail: { stats: { malicious: 0, suspicious: 0, undetected: 9 } } },
      { id: 'abuse', status: 'ok' },
    ]));
    expect(notes[0]?.title).toMatch(/Malicious|Zararlı/);
    expect(notes[0]?.message).toContain('1.2.3.4');
    expect(notes[0]?.message).toContain('VirusTotal');
  });

  it('leaves VirusTotal counts out when VirusTotal failed', async () => {
    await notifyContextMenuScanOutcome(payload('unknown', [{ id: 'vt', status: 'error' }]));
    expect(notes[0]?.message).toBe('1.2.3.4');
  });

  it('opens the result on click, only for context notifications', async () => {
    click({ selectionText: '8.8.8.8', menuItemId: 'vt-check-ioc' }, { windowId: 7 });
    await notifyContextMenuScanOutcome(payload('clean', []));
    expect(contextNotificationWindowId(notes[0]!.id)).toBe(7);
    clickNote('skuldsight-queue-1');
    await flush();
    expect(popupOpen).not.toHaveBeenCalled();
    clickNote(notes[0]!.id);
    await flush();
    expect(popupOpen).toHaveBeenCalledOnce();
  });

  it('opens the news tab from a news notification', async () => {
    clickNote('skuldsight-news-7-123');
    await flush();
    expect(popupOpen).toHaveBeenCalledOnce();
    expect(await chrome.storage.local.get('vtPopupActiveTab')).toEqual({ vtPopupActiveTab: 'news' });
    expect(chrome.notifications.clear).toHaveBeenCalledWith('skuldsight-news-7-123');
  });
});

it('reads the UI mode before opening on a cold worker', async () => {
  vi.resetModules();
  await chrome.storage.local.set({ [UI_MODE_KEY]: 'sidepanel' });
  const cold = await import('@/services/settings/uimode');
  expect(cold.openSkuldSightUi).not.toBe(openSkuldSightUi);
  await expect(cold.openSkuldSightUi({ tab: { windowId: 1 } })).resolves.toEqual({ ok: true, mode: 'sidepanel' });
});
