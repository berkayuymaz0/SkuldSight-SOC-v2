/** @vitest-environment happy-dom */
// Sonuç kartındaki SIEM menüsü: sıralama, kopyalama, kapanma.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const copy = vi.hoisted(() => vi.fn(async (_text: string) => {}));
vi.mock('@/ui/popup/helpers', () => ({ copyToClipboard: copy, showCopyToast: vi.fn() }));

import { SIEM_PLATFORM_LABELS } from '@/shared/siem';
import { popupState, type ScanResultPayload } from '@/ui/popup/state';
import { closeSiemMenu, paintSiemTrigger, syncSiemMenu, wireSiemMenu } from './siem-menu';

const URL_IOC = 'https://evil.com/a"b';
let stored: Record<string, unknown>;
let onStored: (changes: object, area: string) => void;
const menu = () => document.getElementById('siem-menu')!;
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('#siem-platforms button')];
const main = () => document.getElementById('btn-siem-query')!;
const arrow = () => document.getElementById('btn-siem-menu')!;
const mount = async (last?: string) => {
  stored = { ...stored, vtSiemPlatform: last };
  wireSiemMenu();
  await vi.waitFor(() => expect(main().textContent).toBe(last ? SIEM_PLATFORM_LABELS[last as 'spl'] : 'SIEM query'));
  show(URL_IOC, 'url');
};
const show = (ioc: string, iocKind: string) => {
  popupState.lastResultPayload = { ok: true, ioc, iocKind } as ScanResultPayload;
  syncSiemMenu({ ioc, iocKind });
};
const open = async () => {
  arrow().click();
  await vi.waitFor(() => expect(menu().hidden).toBe(false));
};

beforeEach(async () => {
  copy.mockClear();
  stored = { vtSiemPlatform: 'sigma', vtSiemTemplates: { spl: { url: 'mine url="{{ioc}}"' } } };
  vi.stubGlobal('chrome', {
    runtime: {},
    storage: { onChanged: { addListener: (fn: typeof onStored) => { onStored = fn; } }, local: {
      get: vi.fn(async () => stored),
      set: vi.fn(async (items: object) => { Object.assign(stored, items); }),
    } },
  });
  document.body.innerHTML = `<div id="siem-action"><button id="btn-siem-query"><span id="siem-query-label"></span></button>
    <button id="btn-siem-menu" aria-expanded="false"></button></div>
    <div id="siem-menu" hidden><div id="siem-platforms"></div><p id="siem-field-note" hidden></p></div>`;
  await mount('sigma');
});
afterEach(() => vi.unstubAllGlobals());

describe('SIEM menu', () => {
  it('marks the last platform in a fixed list and copies the user template, escaped', async () => {
    await open();
    expect(buttons().map((b) => b.textContent)).toEqual(['Defender KQL', 'Sentinel KQL', 'Splunk SPL', 'Sigma', 'QRadar AQL']);
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'true', 'false']);
    expect(document.activeElement).toBe(buttons()[3]);
    buttons()[2]!.click();
    await vi.waitFor(() => expect(stored.vtSiemPlatform).toBe('spl'));
    expect(copy).toHaveBeenCalledWith('mine url="https://evil.com/a\\"b"');
    expect(menu().hidden).toBe(true);
    expect(main().textContent).toBe('Splunk SPL');

    copy.mockClear();
    main().click();
    await vi.waitFor(() => expect(copy).toHaveBeenCalledWith('mine url="https://evil.com/a\\"b"'));
    expect(menu().hidden).toBe(true);
  });

  it('opens the list when nothing was chosen yet', async () => {
    document.body.innerHTML = document.body.innerHTML; // drop the listeners of beforeEach
    await mount();
    main().click();
    await vi.waitFor(() => expect(menu().hidden).toBe(false));
    expect(copy).not.toHaveBeenCalled();
    expect(buttons().every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  it('opens the list with the Up key and follows a choice made in another view', async () => {
    main().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await vi.waitFor(() => expect(menu().hidden).toBe(false));
    onStored({ vtSiemPlatform: { newValue: 'aql' } }, 'local');
    expect(main().textContent).toBe('QRadar AQL');
    expect(main().title).toContain('QRadar:');
    show('8.8.8.8', 'ip');
    expect(main().title).not.toContain('QRadar:');
    paintSiemTrigger();
    expect(main().textContent).toBe('QRadar AQL');
  });

  it('shows the QRadar note only for fields that differ', async () => {
    await open();
    expect(document.getElementById('siem-field-note')!.hidden).toBe(false);
    show('8.8.8.8', 'ip');
    expect(menu().hidden).toBe(true);
    await open();
    expect(document.getElementById('siem-field-note')!.hidden).toBe(true);
  });

  it('stays open when the same result is drawn again, and hides for an unknown kind', async () => {
    await open();
    syncSiemMenu({ ioc: URL_IOC, iocKind: 'url' });
    expect(menu().hidden).toBe(false);
    expect(closeSiemMenu()).toBe(true);
    expect(closeSiemMenu()).toBe(false);
    show('x', 'unknown');
    expect(document.getElementById('siem-action')!.hidden).toBe(true);
  });
});
