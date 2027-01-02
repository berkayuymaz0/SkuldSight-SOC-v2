/** @vitest-environment happy-dom */
// Toplama portu (birleştirme, okunamayan sayfa) ve Sayfa sekmesi.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const run = vi.hoisted(() => vi.fn());
const showVulnTab = vi.hoisted(() => vi.fn());
vi.mock('@/ui/popup/vulns/show', () => ({ showVulnTab }));
const busy = vi.hoisted(() => ({ value: false }));
vi.mock('./port-client', () => ({ runSingleScan: run, runBatchScan: run, stopBatchScan: vi.fn(), stopSingleScan: vi.fn() }));
vi.mock('@/ui/popup/helpers', async (original) => ({
  ...(await original<object>()), isScanBusy: () => busy.value, showCopyToast: vi.fn(),
}));

import { setLang } from '@/i18n';
import { dom, popupState, type ScanResultPayload } from '@/ui/popup/state';
import { noteScanned } from '@/ui/popup/scanned-iocs';
import { setActiveTab } from '@/ui/popup/feeds';
import { repaintPageCollect, resetPageCollectForTests, wirePageCollect } from './page-collect';
import { batchMinutes } from '@/shared/scan/vt-pace';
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
    expect(await result).toEqual({ pageHost: 'blog.vendor.com', truncated: true, items: [], cves: [] });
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
    expect(document.querySelector('.page-collect-copy')!.textContent).toBe('Copy all (2)');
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

  it('does not say "none found" about a page it could not read completely', async () => {
    byId('btn-page-refresh').click();
    await answer([], '');
    expect(byId('page-status').textContent).toContain('could not be read completely');
    byId('btn-page-refresh').click();
    await answer(IOCS, '');
    expect(byId('page-collect').textContent).toContain('IoCs may be missing');
    byId('btn-page-refresh').click();
    await answer([]);
    expect(byId('page-status').textContent).not.toContain('completely');
  });

  it('reads the new page by itself while nothing is ticked, once it has loaded', async () => {
    updated(7, { status: 'loading' });
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toBe(1);
    updated(7, { status: 'complete' });
    await answer([{ kind: 'ip', value: '45.10.1.1', count: 1 }], 'other.example.net');
    expect(reads()).toBe(2);
    expect(byId('page-stale').hidden).toBe(true);
    setActiveTab('scan');
    activated({ tabId: 9, windowId: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(reads()).toBe(2);
  });

  it('shows the verdict of rows that were scanned, whatever started the scan', async () => {
    noteScanned({ ok: true, ioc: '185.220.101.4', iocKind: 'ip', threatLevel: 'malicious' } as ScanResultPayload);
    noteScanned({ ok: true, ioc: 'login.microsoft.com', iocKind: 'domain', threatLevel: 'clean', savedAt: 1 } as ScanResultPayload);
    setActiveTab('scan');
    setActiveTab('page');
    await vi.advanceTimersByTimeAsync(0);
    expect(open('185.220.101.4').querySelector('.is-malicious')).not.toBeNull();
    expect(open('microsoft').querySelector('.page-collect-verdict')).toBeNull();
  });

  it('moves through the list with the arrow keys, one row in the Tab order', () => {
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const tabbable = () => [...document.querySelectorAll<HTMLElement>('.page-collect-open')].filter((row) => row.tabIndex === 0);
    expect(tabbable()).toEqual([open('185.220.101.4')]);
    open('185.220.101.4').focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(open('microsoft'));
    press('End');
    expect(document.activeElement).toBe(open('evil.com'));
    press('ArrowDown');
    expect(tabbable()).toEqual([open('evil.com')]);
  });

  it('lists link targets apart and copies without them, also as [.]', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { written.push(text); } } });
    byId('btn-page-refresh').click();
    await answer([{ kind: 'url', value: 'https://hidden.example.org/x', count: 1, link: true }, ...IOCS]);
    const rows = [...document.querySelectorAll('.page-collect-list li')].map((row) => row.className);
    expect(rows.slice(-2)).toEqual(['page-collect-group', 'page-collect-row']);
    document.querySelector<HTMLButtonElement>('.page-collect-copy')!.click();
    document.querySelector<HTMLButtonElement>('.page-collect-safe')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(written).toEqual(['185.220.101.4\n<img src=x>.evil.com', '185[.]220[.]101[.]4\n<img src=x>[.]evil[.]com']);
  });

  it('cuts a too long choice down to what one batch takes', async () => {
    byId('btn-page-refresh').click();
    await answer(Array.from({ length: 260 }, (_, i) => ({ kind: 'domain', value: `h${i}.evil.net`, count: 1 })));
    const keep = () => document.querySelector<HTMLButtonElement>('.page-collect-keep')!;
    expect(keep().hidden).toBe(true);
    document.querySelector<HTMLInputElement>('.page-collect-all input')!.click();
    expect(scanButton().disabled).toBe(true);
    keep().click();
    expect(ticks().filter(Boolean)).toHaveLength(250);
    expect(scanButton().disabled).toBe(false);
    expect(keep().hidden).toBe(true);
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

  it('marks the list as old while something is ticked, until the reader is back or reads again', async () => {
    const note = byId('page-stale');
    box('evil.com').click();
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
  expect(batchMinutes(30, pacing)).toBe(8);
});

describe('CVE numbers in the Page tab', () => {
  const sendMessage = vi.fn();
  const open = async (iocs: unknown[], cves: unknown[]) => {
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = sendMessage;
    document.body.innerHTML = '<p id="page-status"></p><div id="page-collect"></div><button id="btn-page-refresh"></button>';
    resetPageCollectForTests();
    wirePageCollect();
    setActiveTab('page');
    await vi.advanceTimersByTimeAsync(0);
    message({ type: 'started' });
    message({ ...done(iocs), cves });
    await vi.advanceTimersByTimeAsync(300);
  };
  const values = () => [...document.querySelectorAll('.page-collect-value')].map((node) => node.textContent);
  beforeEach(() => { showVulnTab.mockReset(); sendMessage.mockReset(); });

  it('stand in their own group and are asked about only when pressed', async () => {
    await open([{ kind: 'ip', value: '185.220.101.4', count: 1 }], [{ value: 'CVE-2024-3400', count: 2 }]);
    expect(values()).toEqual(['CVE-2024-3400', '185.220.101.4']);
    expect(document.querySelector('.page-collect-group')!.textContent).toBe('CVEs (1)');
    expect(sendMessage).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>('.page-collect-open')!.click();
    expect(showVulnTab).toHaveBeenCalledWith('CVE-2024-3400');
    expect(run).not.toHaveBeenCalled();
  });

  it('never enter a scan through "Select all"', async () => {
    await open([{ kind: 'ip', value: '185.220.101.4', count: 1 }], [{ value: 'CVE-2024-3400', count: 1 }]);
    document.querySelector<HTMLInputElement>('.page-collect-all input')!.click();
    expect(document.querySelector('.page-collect-scan')!.textContent).toBe('Scan 1 IoC');
  });

  it('are shown on a page without any indicator, without scan controls', async () => {
    await open([], [{ value: 'CVE-2024-3400', count: 1 }]);
    expect(values()).toEqual(['CVE-2024-3400']);
    expect(document.getElementById('page-status')!.textContent).toBe('1 CVE found on this page');
    expect(document.querySelector<HTMLElement>('.page-collect-all')!.hidden).toBe(true);
    expect(document.querySelector('.page-collect-copy')!.textContent).toBe('Copy all (1)');
  });
});
