/** @vitest-environment happy-dom */
// Options Notlar sekmesi: arama, süzme, içe aktarma onayı.

import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), confirm: vi.fn(async () => true), toast: vi.fn(), tab: (_: string) => {} }));
vi.mock('@/messaging/protocol', () => ({ sendMessage: mocks.send }));
vi.mock('./confirm-dialog', () => ({ showConfirm: mocks.confirm }));
vi.mock('./settings/shared', async () => ({ showToast: mocks.toast, t: (await import('@/i18n')).t }));
vi.mock('./tabs', () => ({
  getActiveOptionsTab: () => 'notes',
  onOptionsTabChange: (fn: (tab: string) => void) => { mocks.tab = fn; },
}));

import { setLang } from '@/i18n';
import { bindNotesPanel, readNotesFile } from './notes-panel';

const note = (value: string, tags: string[], text = '') =>
  ({ kind: 'domain', value, tags, note: text, createdAt: 1, updatedAt: 1 });
const rows = () => [...document.querySelectorAll('.notes-value')].map((el) => el.textContent);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const summary = { added: 2, updated: 1, unchanged: 0, invalid: 3, overflow: 0 };
let list: unknown[];

async function importFile(content: string): Promise<void> {
  const input = document.getElementById('notes-file') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([content], 'n.json')] });
  input.dispatchEvent(new Event('change'));
  await settle();
}
const imports = () => mocks.send.mock.calls.filter(([type]) => type === 'IMPORT_ANNOTATIONS').map(([, data]) => data.dryRun);

beforeEach(async () => {
  setLang('en');
  vi.clearAllMocks();
  list = [note('evil.com', ['fp'], 'Müşteri VPN'), note('bad.net', ['Customer A']), note('third.org', [], 'x')];
  mocks.send.mockImplementation(async (type: string) =>
    type === 'LIST_ANNOTATIONS' ? { ok: true, annotations: list } : { ok: true, summary });
  vi.stubGlobal('chrome', { storage: { onChanged: { addListener: vi.fn() } } });
  const html = readFileSync('src/entrypoints/options/index.html', 'utf8');
  document.body.innerHTML = /<div id="panel-notes"[\s\S]*?(?=<div id="panel-data")/.exec(html)![0];
  bindNotesPanel();
  mocks.tab('notes');
  await settle();
});

it('searches value, text and translated tag, and filters by tag', () => {
  const search = document.getElementById('notes-search') as HTMLInputElement;
  const find = (text: string) => { search.value = text; search.dispatchEvent(new Event('input')); return rows(); };
  expect(rows()).toEqual(['evil.com', 'bad.net', 'third.org']);
  expect(find('false pos')).toEqual(['evil.com']);
  expect(find('vpn')).toEqual(['evil.com']);
  expect(find('nothing')).toEqual([]);
  find('');
  const tag = document.getElementById('notes-tag') as HTMLSelectElement;
  tag.value = 'Customer A';
  tag.dispatchEvent(new Event('change'));
  expect(rows()).toEqual(['bad.net']);
  expect(document.getElementById('notes-count')!.textContent).toBe('1 of 3 notes');
});

it('imports only after the counts are confirmed', async () => {
  const file = JSON.stringify({ format: 'skuldsight-notes', version: 1, annotations: [{}] });
  mocks.confirm.mockResolvedValueOnce(false);
  await importFile(file);
  expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining('New: 2. Updated: 1.') }));
  expect(imports()).toEqual([true]);
  await importFile(file);
  expect(imports()).toEqual([true, true, false]);
});

it('refuses other files without asking the background', async () => {
  await importFile('{"annotations":[]}');
  await importFile('not json');
  expect(imports()).toEqual([]);
  expect(mocks.toast).toHaveBeenCalledTimes(2);
  expect(readNotesFile('null')).toBeNull();
});

it('does not report success when the background refuses', async () => {
  mocks.send.mockImplementation(async (type: string) =>
    type === 'LIST_ANNOTATIONS' ? { ok: true, annotations: list } : { ok: false, error: 'invalid_payload' });
  document.getElementById('btn-notes-clear')!.click();
  await settle();
  expect(mocks.toast).toHaveBeenCalledWith(expect.any(String), 'error');
  expect(rows()).toHaveLength(3);
});

it('keeps unsaved text through a search and while another note is edited', async () => {
  const row = (value: string) => [...document.querySelectorAll<HTMLElement>('.notes-row')].find((el) => el.dataset.key === `domain:${value}`)!;
  const edit = (value: string) => row(value).querySelector('button')!.click();
  edit('evil.com');
  const text = row('evil.com').querySelector('textarea')!;
  text.value = 'long new text';
  text.dispatchEvent(new Event('input', { bubbles: true }));
  const search = document.getElementById('notes-search') as HTMLInputElement;
  for (const query of ['bad', '']) { search.value = query; search.dispatchEvent(new Event('input')); }
  edit('bad.net');
  expect(row('evil.com').querySelector('textarea')!.value).toBe('long new text');
  expect(row('bad.net').querySelector('textarea')).toBeTruthy();
});

it('says that emptying a note deleted it', async () => {
  mocks.send.mockImplementation(async (type: string) =>
    type === 'LIST_ANNOTATIONS' ? { ok: true, annotations: list } : { ok: true, annotation: null });
  document.querySelector<HTMLButtonElement>('.notes-row button')!.click();
  document.querySelector('.notes-row form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  expect(mocks.toast).toHaveBeenCalledWith('Note deleted');
});

it('finds words with a capital I in Turkish', () => {
  setLang('tr');
  list.push(note('EVIL.INFO', [], 'Incident 42 İstanbul'));
  mocks.tab('notes');
  return settle().then(() => {
    const search = document.getElementById('notes-search') as HTMLInputElement;
    for (const query of ['incident', 'INCIDENT', 'istanbul', 'evil.info']) {
      search.value = query;
      search.dispatchEvent(new Event('input'));
      expect(rows()).toContain('EVIL.INFO');
    }
  });
});

it('exports notes added elsewhere while an editor is open, and guards unsaved text', async () => {
  let blob: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { blob = b as Blob; return 'blob:x'; });
  document.querySelector<HTMLButtonElement>('.notes-row button')!.click();
  const leave = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  expect(leave()).toBe(false);
  document.querySelector('.notes-row textarea')!.dispatchEvent(new Event('input', { bubbles: true }));
  expect(leave()).toBe(true);
  list.push(note('late.com', ['fp']));
  document.getElementById('btn-notes-export')!.click();
  await settle();
  expect(await blob!.text()).toContain('late.com');
});
