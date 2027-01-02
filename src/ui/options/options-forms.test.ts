// @vitest-environment happy-dom
// Ayar formları: geri alma, profil kaydı kapsamı ve durum yenileme sırası.

import fs from 'node:fs';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const send = vi.hoisted(() => vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ ok: true })));
vi.mock('@/messaging/protocol', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  sendMessage: send,
}));

import { STORAGE_KEYS } from '@/shared/core';
import {
  getDefaultScanPresetsMap,
  storagePayloadFromPresets,
  type ScanPresetsMap,
} from '@/shared/presets';

// `dom` looks its elements up at import time, so these load after the page is in place.
let isFormDirty: typeof import('./form-dirty').isFormDirty;
let refreshVtIntegrationStatus: typeof import('./integration-status').refreshVtIntegrationStatus;
let getPageIocListPayload: typeof import('./settings/page-ioc-lists').getPageIocListPayload;
let dom: typeof import('./state').dom;
let presetInputs: typeof import('./state').presetInputs;
const SCAN_PRESETS_KEY = STORAGE_KEYS.scanPresets;

const RULES = 'https://a.com/x?q=1|2\nb.com';

function toggle(el: HTMLInputElement | null | undefined): void {
  el!.checked = !el!.checked;
  el!.dispatchEvent(new Event('change', { bubbles: true }));
}

async function stored(): Promise<ScanPresetsMap> {
  return ((await chrome.storage.local.get(SCAN_PRESETS_KEY))[SCAN_PRESETS_KEY] as { presets: ScanPresetsMap }).presets;
}

async function submit(form: HTMLFormElement | null): Promise<void> {
  form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(isFormDirty(form!.id)).toBe(false));
}

beforeAll(async () => {
  fakeBrowser.reset();
  const html = fs.readFileSync('src/entrypoints/options/index.html', 'utf8');
  document.body.innerHTML = html
    .slice(html.indexOf('<body'))
    .replace(/^<body[^>]*>/, '')
    .replace(/<script[\s\S]*?<\/script>/g, '');
  await chrome.storage.local.set({
    [SCAN_PRESETS_KEY]: storagePayloadFromPresets(getDefaultScanPresetsMap()),
    vtDomainBadgeBlacklist: RULES,
  });
  ({ isFormDirty } = await import('./form-dirty'));
  ({ refreshVtIntegrationStatus } = await import('./integration-status'));
  ({ getPageIocListPayload } = await import('./settings/page-ioc-lists'));
  ({ dom, presetInputs } = await import('./state'));
  await (await import('./mount')).mountOptions();
});

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({ ok: true });
});

it('reverts to the loaded profile, not to an empty form', () => {
  const row = presetInputs.analyst;
  toggle(row.rel);
  expect(isFormDirty('vt-presets-form')).toBe(true);
  dom.unsavedRevert?.click();
  expect([row.rel?.checked, row.relSec?.checked, row.relSec?.disabled, row.engine?.checked]).toEqual([true, true, false, true]);
  expect(isFormDirty('vt-presets-form')).toBe(false);
});

it('keeps a list rule that contains "|" when reverting', () => {
  toggle(dom.contentIocBadges);
  expect(isFormDirty('page-badges-form')).toBe(true);
  dom.unsavedRevert?.click();
  expect(getPageIocListPayload().vtDomainBadgeBlacklist).toBe(RULES);
});

it('saves only the changed VT field and leaves unsaved AbuseIPDB edits alone', async () => {
  const before = await stored();
  toggle(presetInputs.quick.abuseReports);
  toggle(presetInputs.detailed.engine);
  await submit(dom.vtPresetsForm);
  const after = await stored();
  expect(after.quick.ip.abuseReports).toBe(false);
  expect(after.detailed.url).toEqual({ ...before.detailed.url, labels: 'extended' });
  expect(after.detailed.ip.relMode).toBe('primary');
  expect(after.analyst).toEqual(before.analyst);
  expect(presetInputs.quick.abuseReports?.checked).toBe(true);
  expect(isFormDirty('abuse-presets-form')).toBe(true);
  await submit(dom.abusePresetsForm);
  expect((await stored()).quick.ip.abuseReports).toBe(true);
  expect((await stored()).detailed.url.labels).toBe('extended');
});

it('ignores an older connection answer that arrives late', async () => {
  const answers: ((value: unknown) => void)[] = [];
  send.mockImplementation(async (type: unknown) => {
    if (type === 'HAS_API_KEY') return { hasKey: true };
    if (type === 'TEST_INTEGRATION_CONNECTION') return new Promise((resolve) => answers.push(resolve));
    return { ok: false };
  });
  const older = refreshVtIntegrationStatus();
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  const newer = refreshVtIntegrationStatus();
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  answers[1]!({ ok: true });
  await newer;
  answers[0]!({ ok: false, error: 'unauthorized' });
  await older;
  expect(dom.vtIntegrationStatus?.classList.contains('conn-status-ok')).toBe(true);
});

const ruleBox = () => document.getElementById('page-ioc-rule-input') as HTMLInputElement;
const toastTone = () => dom.toast?.className ?? '';

it('shows highlighting as off until it is switched on', () => {
  expect(dom.contentIocBadges?.checked).toBe(false);
});

it('saves a rule that was typed but not added', async () => {
  toggle(dom.contentIocBadges);
  ruleBox().value = 'typed.example';
  await submit(dom.pageBadgesForm);
  const saved = (await chrome.storage.local.get('vtDomainBadgeBlacklist')).vtDomainBadgeBlacklist;
  expect(saved).toBe(`${RULES}\ntyped.example`);
  expect(ruleBox().value).toBe('');
});

it('stops the save and keeps the text when the typed rule can never match', async () => {
  ruleBox().value = 'mail.*.com';
  dom.pageBadgesForm!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  expect(ruleBox().value).toBe('mail.*.com');
  expect(ruleBox().getAttribute('aria-invalid')).toBe('true');
  expect(toastTone()).toContain('toast--warn');
  expect(getPageIocListPayload().vtDomainBadgeBlacklist).not.toContain('mail.');
  ruleBox().value = '';
});

it('adds each line of a pasted list', () => {
  const paste = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'p1.example\np2.example\n' } });
  ruleBox().dispatchEvent(paste);
  expect(paste.defaultPrevented).toBe(true);
  expect(getPageIocListPayload().vtDomainBadgeBlacklist.split('\n').slice(-2)).toEqual(['p1.example', 'p2.example']);
});

it('keeps edits made while the save is running as unsaved', async () => {
  const { withFormSubmit } = await import('./form-dirty');
  let finish!: () => void;
  toggle(dom.notifyNews);
  withFormSubmit('general-form', null, () => new Promise<void>((resolve) => { finish = resolve; }), {
    errToastKey: 'toastErrBehaviorSave', logTag: 'test',
  });
  toggle(dom.notifyContext);
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(isFormDirty('general-form')).toBe(true);
  const context = dom.notifyContext!.checked;
  const news = dom.notifyNews!.checked;
  dom.unsavedRevert?.click();
  expect([dom.notifyNews!.checked, dom.notifyContext!.checked]).toEqual([news, !context]);
});

it('shows a failed connection test as an error', async () => {
  send.mockResolvedValue({ ok: false, error: 'unauthorized' });
  const { testVtConnection } = await import('./settings/api-keys');
  await testVtConnection('k');
  expect(toastTone()).toContain('toast--error');
});

it('saves the VirusTotal user name and refuses an API key typed there', async () => {
  const saved = () => send.mock.calls.filter(([type]) => type === 'SET_INTEGRATION_SETTINGS')
    .map(([, data]) => (data as { extras?: Record<string, unknown> }).extras?.vtUsername);
  const type = (value: string) => {
    dom.vtUsername!.value = value;
    dom.vtUsername!.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const before = saved().length;
  type('a'.repeat(64));
  dom.vtIntegrationForm!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  expect(isFormDirty('vt-integration-form')).toBe(true);
  expect(dom.vtUsername!.getAttribute('aria-invalid')).toBe('true');
  type(' analyst42 ');
  expect(dom.vtUsername!.hasAttribute('aria-invalid')).toBe(false);
  await submit(dom.vtIntegrationForm);
  expect(saved().slice(before)).toEqual(['analyst42']);
});
