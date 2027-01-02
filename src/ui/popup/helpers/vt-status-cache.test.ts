/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('./messaging', () => ({ sendToBackground: send }));

import { setLang } from '@/i18n';
import { dom } from '@/ui/popup/state';
import { openOptions } from './theme-lang';
import { invalidateVtStatusCache, refreshVtConnectionUi } from './vt-status-cache';

const DAY = 24 * 60 * 60 * 1000;
let test: object;
let days: number;

beforeEach(() => {
  fakeBrowser.reset();
  setLang('en');
  invalidateVtStatusCache();
  test = { ok: true };
  days = 10;
  document.body.innerHTML = '<span id="c"></span><p id="h" hidden><span data-i18n="noApiKey"></span></p>';
  dom.connStatus = document.getElementById('c');
  dom.noKeyHint = document.getElementById('h');
  send.mockImplementation(async (type: string, data?: { integrationId: string }) =>
    type === 'TEST_INTEGRATION_CONNECTION' ? test
      : type === 'GET_VT_QUOTAS' ? { ok: false }
        : { ok: true, hasKey: true, expiresAt: Date.now() + (data?.integrationId === 'otx' ? days : 10) * DAY - 1000 });
});

it.each([
  ['unauthorized', 'Key refused'],
  ['http_429', 'Rate limit'],
  ['exception', 'Connection problem'],
])('tells a refused key from a network problem: %s', async (error, text) => {
  test = { ok: false, error };
  await refreshVtConnectionUi(true);
  expect(dom.connStatus!.textContent).toBe(text);
});

it('warns in the last three days and points to that key', async () => {
  await refreshVtConnectionUi(true);
  await new Promise((resolve) => setTimeout(resolve));
  expect(dom.noKeyHint!.hidden).toBe(true);
  days = 2;
  await refreshVtConnectionUi(true);
  await vi.waitFor(() => expect(dom.noKeyHint!.hidden).toBe(false));
  expect(dom.noKeyHint!.textContent).toContain('AlienVault OTX: the saved key is deleted within 2 day(s)');
  expect(dom.noKeyHint!.dataset.tab).toBe('otx');
});

it('moves an open settings tab instead of opening another one', async () => {
  const base = 'chrome-extension://x/options.html';
  const open = vi.fn(async () => ({}));
  const update = vi.fn(async () => ({}));
  const contexts = vi.fn(async () => [{ documentUrl: `${base}#general`, tabId: 7, windowId: 1 }] as object[]);
  vi.stubGlobal('chrome', {
    ...chrome,
    runtime: { getURL: (path: string) => `chrome-extension://x/${path}`, openOptionsPage: vi.fn(), getContexts: contexts },
    tabs: { update, create: open }, windows: { update: vi.fn(async () => ({})) },
  });
  openOptions('integrations/vt');
  await vi.waitFor(() => expect(update).toHaveBeenCalledWith(7, { active: true, url: `${base}#integrations/vt` }));
  expect(open).not.toHaveBeenCalled();
  // Already there: loading it again would lose what was typed.
  openOptions('general');
  await vi.waitFor(() => expect(update).toHaveBeenLastCalledWith(7, { active: true }));
  contexts.mockResolvedValue([]);
  openOptions('siem');
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith({ url: `${base}#siem` }));
  vi.unstubAllGlobals();
});
