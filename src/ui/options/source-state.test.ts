/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const { sendMessage } = vi.hoisted(() => ({ sendMessage: vi.fn() }));
vi.mock('@/messaging/protocol', () => ({ sendMessage }));

import { setLang } from '@/i18n';
import { INTEGRATION_ENABLED_KEY } from '@/shared/integrations/catalog';
import { keysLostBy, paintKeyExpiries, paintSourceStates } from './source-state';

const DAY = 24 * 60 * 60 * 1000;
const byId = (id: string) => document.getElementById(id)!;

beforeEach(() => {
  fakeBrowser.reset();
  setLang('en');
  document.body.innerHTML = ['vt', 'usom', 'keyless'].map((id) => `<div><span id="${id}-integration-status">x</span></div>`).join('');
  sendMessage.mockImplementation(async (_type: string, { integrationId }: { integrationId: string }) =>
    ({ vt: { ok: true, hasKey: true, expiresAt: Date.now() + 2 * DAY }, otx: { ok: true, hasKey: true, expiresAt: Date.now() + 13 * DAY } })[integrationId]
      ?? { ok: true, hasKey: false });
});

it('says which sources are off instead of "ready"', async () => {
  await fakeBrowser.storage.local.set({ [INTEGRATION_ENABLED_KEY]: { usom: false, internetdb: true, spamhaus: false } });
  await paintSourceStates();
  expect(byId('usom-integration-status').hidden).toBe(true);
  expect(byId('usom-integration-status-off').hidden).toBe(false);
  expect(byId('vt-integration-status-off').hidden).toBe(true);
  expect(byId('keyless-integration-status').textContent).toBe('1 of 4 sources on');
});

it('shows until when a key is kept, and stands out in the last days', async () => {
  await paintKeyExpiries();
  const el = byId('vt-integration-status-expiry');
  expect(el.textContent).toMatch(/^Kept until .*\d{4}$/);
  expect(el.classList.contains('is-soon')).toBe(true);
});

it('names only the keys that a shorter period deletes at once', async () => {
  expect(await keysLostBy(7, 14)).toEqual(['VirusTotal']);
  expect(await keysLostBy(30, 14)).toEqual([]);
});
