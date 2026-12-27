/** @vitest-environment happy-dom */
// Options SIEM formu gerçek HTML üzerinde: düzenleme, doğrulama, geri alma, kaydetme.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { DEFAULT_SIEM_TEMPLATES } from '@/shared/siem';
import { initFormDirtyTracking, isFormDirty, confirmDiscardUnsavedChanges } from '../form-dirty';
import { bindSiemForm, loadSiemForm } from './form';

let stored: Record<string, unknown>;
const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const area = () => get<HTMLTextAreaElement>('siem-template');
const type = (text: string) => {
  area().value = text;
  area().dispatchEvent(new Event('input', { bubbles: true }));
};
const pick = (id: string, value: string) => {
  get<HTMLSelectElement>(id).value = value;
  get(id).dispatchEvent(new Event('change', { bubbles: true }));
};
const submit = () => get('siem-form').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));

beforeEach(async () => {
  stored = {};
  vi.stubGlobal('chrome', {
    runtime: { id: 'x' },
    storage: {
      onChanged: { addListener: vi.fn() },
      local: {
        get: vi.fn(async () => stored),
        set: vi.fn(async (items: object) => { Object.assign(stored, items); }),
      },
    },
  });
  const html = readFileSync('src/entrypoints/options/index.html', 'utf8');
  document.body.innerHTML = /<form id="siem-form"[\s\S]*?<\/form>/.exec(html)![0];
  initFormDirtyTracking();
  bindSiemForm();
  await loadSiemForm();
});
afterEach(() => vi.unstubAllGlobals());

it('previews edits, is not dirty when only the view changes, and saves changes only', async () => {
  expect(area().value).toBe(DEFAULT_SIEM_TEMPLATES.kql.ip);
  expect(get('siem-preview').textContent).toContain('203.0.113.10');
  pick('siem-platform', 'aql');
  pick('siem-kind', 'url');
  expect(isFormDirty('siem-form')).toBe(false);
  expect(get('siem-options-field-note').hidden).toBe(false);
  type(`SELECT * FROM events WHERE "Full URL" = '{{ioc}}'`);
  expect(isFormDirty('siem-form')).toBe(true);
  expect(get('siem-preview').textContent).toContain('"Full URL"');
  pick('siem-platform', 'spl');
  submit();
  await vi.waitFor(() => expect(isFormDirty('siem-form')).toBe(false));
  expect(stored.vtSiemTemplates).toEqual({ aql: { url: `SELECT * FROM events WHERE "Full URL" = '{{ioc}}'` } });
});

it('refuses a template without the IoC and shows where it is', () => {
  type('DeviceNetworkEvents');
  expect(get('siem-error').textContent).toContain('{{ioc}}');
  pick('siem-platform', 'sigma');
  submit();
  expect(stored.vtSiemTemplates).toBeUndefined();
  expect(get<HTMLSelectElement>('siem-platform').value).toBe('kql');
  expect(document.activeElement).toBe(area());
});

it('restores one template to the built-in text', () => {
  type('x {{ioc}}');
  get('btn-siem-reset').click();
  expect(area().value).toBe(DEFAULT_SIEM_TEMPLATES.kql.ip);
  expect(isFormDirty('siem-form')).toBe(false);
});

it('discards the draft when the user leaves without saving', async () => {
  type('x {{ioc}}');
  vi.stubGlobal('confirm', () => true);
  window.confirm = () => true;
  expect(await confirmDiscardUnsavedChanges()).toBe(true);
  expect(area().value).toBe(DEFAULT_SIEM_TEMPLATES.kql.ip);
  expect(isFormDirty('siem-form')).toBe(false);
});

it('saves the number of days and refuses a wrong one', async () => {
  const days = get<HTMLInputElement>('siem-days');
  const set = (value: string) => { days.value = value; days.dispatchEvent(new Event('input', { bubbles: true })); };
  expect(days.value).toBe('7');
  set('0');
  submit();
  expect(stored.vtSiemDays).toBeUndefined();
  set('30');
  expect(get('siem-preview').textContent).toContain('ago(30d)');
  expect(isFormDirty('siem-form')).toBe(true);
  submit();
  await vi.waitFor(() => expect(isFormDirty('siem-form')).toBe(false));
  expect(stored.vtSiemDays).toBe(30);
});

it('names the quotes that are missing and a placeholder it does not know', () => {
  pick('siem-platform', 'spl');
  pick('siem-kind', 'url');
  type('url={{ioc}}');
  expect(get('siem-error').textContent).toContain('"…"');
  type('url="{{ioc}}" user={{user}}');
  expect(get('siem-error').textContent).toContain('{{user}}');
});
