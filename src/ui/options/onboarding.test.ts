/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const { sendMessage } = vi.hoisted(() => ({ sendMessage: vi.fn() }));
vi.mock('@/messaging/protocol', () => ({ sendMessage }));

import { INTEGRATION_ENABLED_KEY } from '@/shared/integrations/catalog';
import { OPTIONS_SETUP_DISMISSED_KEY, OPTIONS_SETUP_PRESETS_VISITED_KEY } from '@/shared/storage-keys';

import { refreshSetupChecklist } from './onboarding';
import { dom } from './state';

beforeEach(() => {
  fakeBrowser.reset();
  dom.setupChecklist = document.createElement('aside');
  dom.setupChecklist.hidden = true;
});

it.each([
  ['a key, other steps open', { ok: true, hasKey: true }, false],
  ['no key', { ok: true, hasKey: false }, false],
  ['no answer', { ok: false }, true],
])('stays until every step is done: %s', async (_name, answer, hidden) => {
  sendMessage.mockResolvedValue(answer);
  await refreshSetupChecklist();
  expect(dom.setupChecklist!.hidden).toBe(hidden);
  expect(sendMessage.mock.calls.every(([type]) => type === 'HAS_API_KEY')).toBe(true);
});

it('goes away when every step is done, or when it was dismissed', async () => {
  sendMessage.mockResolvedValue({ ok: true, hasKey: true });
  await fakeBrowser.storage.local.set({
    [INTEGRATION_ENABLED_KEY]: { internetdb: true },
    [OPTIONS_SETUP_PRESETS_VISITED_KEY]: true,
  });
  dom.setupChecklist!.hidden = false;
  await refreshSetupChecklist();
  expect(dom.setupChecklist!.hidden).toBe(true);

  await fakeBrowser.storage.local.set({
    [OPTIONS_SETUP_PRESETS_VISITED_KEY]: false,
    [OPTIONS_SETUP_DISMISSED_KEY]: true,
  });
  dom.setupChecklist!.hidden = false;
  await refreshSetupChecklist();
  expect(dom.setupChecklist!.hidden).toBe(true);
});
