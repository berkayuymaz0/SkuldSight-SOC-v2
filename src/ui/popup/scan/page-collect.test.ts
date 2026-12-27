/** @vitest-environment happy-dom */
// Toplama portu (birleştirme, okunamayan sayfa) ve Sayfa sekmesi.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const run = vi.hoisted(() => vi.fn());
const busy = vi.hoisted(() => ({ value: false }));
vi.mock('./single-scan', () => ({ runScan: run }));
vi.mock('@/ui/popup/helpers', async (original) => ({
  ...(await original<object>()), isScanBusy: () => busy.value, showCopyToast: vi.fn(),
}));

import { setLang } from '@/i18n';
import { dom, popupState } from '@/ui/popup/state';
import { setActiveTab } from '@/ui/popup/feeds';
import { estimateVtMinutes, repaintPageCollect, resetPageCollectForTests, wirePageCollect } from './page-collect';
import { collectFromTab } from './page-collect-port';

type Listener = (value?: unknown) => void;
let message: Listener;
let disconnect: Listener;
type TabListener = (a: unknown, b?: unknown) => void;
// The watcher registers once, so its listeners outlive a single test.
let activated: TabListener = () => {};
let updated: TabListener = () => {};
const port = {
  onMessage: { addListener: (fn: Listener) => { message = fn; } },
  onDisconnect: { addListener: (fn: Listener) => { disconnect = fn; } },
  disconnect: vi.fn(),
};
const done = (iocs: unknown[], pageHost = 'blog.vendor.com') => ({ type: 'done', pageHost, truncated: false, iocs });

beforeEach(() => {
  vi.useFakeTimers();
  run.mockReset();
  setLang('en');
  vi.stubGlobal('chrome', {
    runtime: {},
    tabs: {
      query: vi.fn(async () => [{ id: 7, windowId: 1 }]),
      connect: vi.fn(() => port),
      onActivated: { addListener: (fn: TabListener) => { activated = fn; } },
      onUpdated: { addListener: (fn: TabListener) => { updated = fn; } },
    },
    storage: { local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}) } },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('collectFromTab', () => {
  it('waits for every started frame and ignores malformed answers', async () => {
    const result = collectFromTab(7);
    await vi.advanceTimersByTimeAsync(0);
    message({ type: 'started' });
    message({ type: 'started' });
    message(done([{ kind: 'ip', value: '185.220.101.4', count: 1 }]));
    message({ type: 'done', iocs: 'nope' });
    await vi.advanceTimersByTimeAsync(1_000);
    message(done([{ kind: 'ip', value: '185.220.101.4', count: 2 }], ''));
    await vi.advanceTimersByTimeAsync(250);
    expect(await result).toMatchObject({ truncated: false, items: [{ value: '185.220.101.4', count: 3 }] });
    expect(port.disconnect).toHaveBeenCalled();
  });

  it('gives up on a frame that never finishes and reports the gap', async () => {
    const result = collectFromTab(7);
    await vi.advanceTimersByTimeAsync(0);
    message({ type: 'started' });
    message({ type: 'started' });
    message(done([]));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await result).toEqual({ pageHost: 'blog.vendor.com', truncated: true, items: [] });
  });

  it('returns null when no content script answers', async () => {
    const result = collectFromTab(7);
    await vi.advanceTimersByTimeAsync(0);
    disconnect();
    expect(await result).toBeNull();
  });
});

describe('Page tab', () => {
  const byId = (id: string) => document.getElementById(id)!;
  const ticks = () => [...document.querySelectorAll<HTMLInputElement>('.page-collect-list input')].map((box) => box.checked);
  const box = (value: string) => [...document.querySelectorAll('.page-collect-row')]
    .find((row) => row.textContent!.includes(value))!.querySelector('input')!;
  const open = (value: string) => [...document.querySelectorAll<HTMLButtonElement>('.page-collect-open')]
    .find((row) => row.textContent!.includes(value))!;
  const scanButton = () => document.querySelector<HTMLButtonElement>('.page-collect-scan')!;
  const reads = () => vi.mocked(chrome.tabs.connect).mock.calls.length;
  const IOCS = [
    { kind: 'ip', value: '185.220.101.4', count: 3 },
    { kind: 'domain', value: 'login.microsoft.com', count: 1 },
    { kind: 'domain', value: '<img src=x>.evil.com', count: 1 },
  ];
  const answer = async (iocs: unknown[], host?: string) => {
    await vi.advanceTimersByTimeAsync(0);
    message({ type: 'started' });
    message(done(iocs, host));
    await vi.advanceTimersByTimeAsync(250);
  };

  beforeEach(async () => {
    busy.value = false;
    resetPageCollectForTests();
    document.body.innerHTML = `<button id="tab-scan"></button><section id="panel-scan"><textarea></textarea></section>
      <section id="panel-page"><p id="page-host"></p><p id="page-status"></p><button id="btn-page-refresh"></button>
      <p id="page-stale" hidden><button id="btn-page-read"></button></p><div id="page-collect" hidden></div></section>`;
    dom.input = document.querySelector('textarea');
    dom.tabScan = byId('tab-scan') as HTMLButtonElement;
    dom.panelScan = byId('panel-scan');
    dom.panelPage = byId('panel-page');
    wirePageCollect();
    setActiveTab('page');
    await answer(IOCS);
  });

  it('reads the page on opening, ticks nothing and shows page text as text', () => {
    expect(byId('page-host').textContent).toBe('blog.vendor.com');
    expect(byId('page-status').textContent).toBe('3 IoCs found on this page');
    expect(ticks()).toEqual([false, false, false]);
    expect(document.querySelector('.page-collect-list img')).toBeNull();
    expect(scanButton().hidden).toBe(true);
    expect(document.querySelector('.page-collect-copy')!.textContent).toBe('Copy all');
    expect(document.querySelector('.page-collect-status')!.textContent).toContain('Click an IoC');
  });

  it('scans one IoC with one click, whatever is ticked, and marks the row', async () => {
    box('microsoft').click();
    open('185.220.101.4').click();
    expect(popupState.activeTab).toBe('scan');
    expect(dom.input!.value).toBe('185.220.101.4');
    expect(run).toHaveBeenCalledOnce();
    setActiveTab('page');
    await vi.advanceTimersByTimeAsync(0);
    expect(open('185.220.101.4').getAttribute('aria-current')).toBe('true');
    expect(ticks()).toEqual([false, true, false]);
  });

  it('leaves well-known services out of "select all", but not when they are all there is', () => {
    const all = document.querySelector<HTMLInputElement>('.page-collect-all input')!;
    all.click();
    expect(ticks()).toEqual([true, false, true]);
    expect(all.checked).toBe(true);
    expect(scanButton().textContent).toBe('Scan 2 IoCs');
    box('microsoft').click();
    all.click();
    expect(ticks()).toEqual([false, false, false]);
  });

  it('keeps ticks across filters and languages', () => {
    const filters = [...document.querySelectorAll<HTMLButtonElement>('.page-collect-filter')];
    expect(filters.map((chip) => chip.textContent)).toEqual(['All 3', 'IP 1', 'Domain 2']);
    filters[2]!.click();
    expect(ticks()).toEqual([false, false]);
    box('microsoft').click();
    box('evil.com').click();
    setLang('tr');
    repaintPageCollect();
    expect(ticks()).toEqual([true, true]);
    expect(document.querySelector('.page-collect-scan')!.textContent).toBe('2 IoC tara');
    expect(byId('page-status').textContent).toBe('Sayfada 3 IoC bulundu');
  });

  it('scans the ticked ones together and keeps the list for the way back', async () => {
    box('evil.com').click();
    box('185.220.101.4').click();
    document.querySelector<HTMLButtonElement>('.page-collect-scan')!.click();
    expect(popupState.activeTab).toBe('scan');
    expect(dom.input!.value).toBe('185.220.101.4\n<img src=x>.evil.com');
    expect(run).toHaveBeenCalledOnce();
    setActiveTab('page');
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toBe(1);
    expect(ticks()).toEqual([true, false, true]);
  });

  it('stays put while another scan runs', () => {
    busy.value = true;
    open('185.220.101.4').click();
    expect(open('185.220.101.4').hasAttribute('aria-current')).toBe(false);
    expect(popupState.activeTab).toBe('page');
    expect(run).not.toHaveBeenCalled();
  });

  it('keeps the ticks of the same page on refresh, not those of another page', async () => {
    box('microsoft').click();
    const more = [...IOCS, { kind: 'ip', value: '45.10.1.1', count: 1 }];
    byId('btn-page-refresh').click();
    byId('btn-page-refresh').click();
    await answer(more);
    expect(reads()).toBe(2);
    expect(ticks()).toEqual([false, true, false, false]);
    byId('btn-page-refresh').click();
    await answer(more, 'other.example.net');
    expect(ticks()).toEqual([false, false, false, false]);
  });

  it('gives an unscanned list on the Scan tab back after a click', () => {
    dom.input!.value = 'one.com\ntwo.com';
    popupState.inputHasDraft = true;
    run.mockImplementation(() => {
      expect(dom.input!.value).toBe('185.220.101.4');
      popupState.inputHasDraft = false;
    });
    open('185.220.101.4').click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(dom.input!.value).toBe('one.com\ntwo.com');
    expect(popupState.inputHasDraft).toBe(true);
    popupState.inputHasDraft = false;
  });

  it('says so when the page is empty or unreadable, and reads again next time', async () => {
    byId('btn-page-refresh').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(byId('page-status').textContent).toBe('Reading the page…');
    disconnect();
    await vi.advanceTimersByTimeAsync(0);
    expect(byId('page-status').textContent).toContain('cannot be read');
    expect(byId('page-collect').hidden).toBe(true);
    setActiveTab('scan');
    setActiveTab('page');
    await answer([]);
    expect(byId('page-status').textContent).toBe('No IoCs were found on this page.');
    setActiveTab('page');
    await answer(IOCS);
    expect(ticks()).toHaveLength(3);
  });

  it('marks the list as old on another page, until the reader is back or reads again', async () => {
    const note = byId('page-stale');
    activated({ tabId: 9, windowId: 2 });
    updated(9, { status: 'loading' });
    updated(7, { title: 'x' });
    expect(note.hidden).toBe(true);
    activated({ tabId: 9, windowId: 1 });
    expect(note.hidden).toBe(false);
    expect(ticks()).toHaveLength(3);
    activated({ tabId: 7, windowId: 1 });
    expect(note.hidden).toBe(true);
    updated(7, { status: 'loading' });
    activated({ tabId: 7, windowId: 1 });
    expect(note.hidden).toBe(false);
    expect(reads()).toBe(1);
    byId('btn-page-read').click();
    await answer(IOCS);
    expect(note.hidden).toBe(true);
    expect(document.activeElement).toBe(byId('btn-page-refresh'));
  });
});

it('estimates minutes from the saved VirusTotal pace', () => {
  popupState.scanPresets = {} as typeof popupState.scanPresets;
  const pacing = { enabled: true, intervalMs: 16_000, intervalCap: 1 };
  expect(estimateVtMinutes(Array(30).fill('ip'), pacing, 'quick')).toBe(8);
});
