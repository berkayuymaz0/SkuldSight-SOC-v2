/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const { sendMessage } = vi.hoisted(() => ({ sendMessage: vi.fn() }));
vi.mock('@/messaging/protocol', () => ({ sendMessage }));

import { refreshSetupChecklist } from './onboarding';
import { dom } from './state';

beforeEach(() => {
  fakeBrowser.reset();
  dom.setupChecklist = document.createElement('aside');
  dom.setupChecklist.hidden = true;
});

it.each([
  ['a saved key', { ok: true, hasKey: true }, true],
  ['no key', { ok: true, hasKey: false }, false],
])('decides from the key alone: %s', async (_name, answer, hidden) => {
  sendMessage.mockResolvedValue(answer);
  await refreshSetupChecklist();
  expect(dom.setupChecklist!.hidden).toBe(hidden);
  expect(sendMessage.mock.calls.every(([type]) => type === 'HAS_API_KEY')).toBe(true);
});
