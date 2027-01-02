/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), toast: vi.fn() }));
vi.mock('@/ui/popup/helpers', () => ({ sendToBackground: mocks.send, showCopyToast: mocks.toast }));

import { setLang, t } from '@/i18n';
import type { Annotation } from '@/shared/annotations';
import { refreshNoteBlock, showNoteWithoutResult, syncNoteBlock } from './note-block';

let session: Record<string, unknown> = {};
let store: Record<string, Annotation>;
let full = false;
const root = () => document.getElementById('result-note')!;
const button = (text: string) => [...root().querySelectorAll('button')].find((b) => b.textContent === text)!;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const show = async (ioc: string) => { syncNoteBlock({ ioc, iocKind: 'domain' }); await settle(); };

beforeEach(async () => {
  setLang('en');
  session = {};
  vi.stubGlobal('chrome', { storage: { session: {
    get: async (key: string) => ({ [key]: session[key] }),
    set: async (values: object) => { Object.assign(session, values); },
    remove: async (key: string) => { delete session[key]; },
  } } });
  store = {};
  full = false;
  mocks.toast.mockReset();
  mocks.send.mockImplementation(async (type: string, data: { ioc: string; tags: string[]; note: string; base?: number }) => {
    if (type === 'GET_ANNOTATION') return { ok: true, annotation: store[data.ioc] ?? null };
    if (type === 'GET_NOTE_TAGS') return { ok: true, tags: ['APT'] };
    if (type === 'DELETE_ANNOTATION') { delete store[data.ioc]; return { ok: true }; }
    const now = store[data.ioc];
    if (now && data.base !== undefined && data.base !== now.updatedAt) return { ok: false, errorKey: 'errorNoteChanged', annotation: now };
    if (full) return { ok: false, errorKey: 'errorNotesFull' };
    store[data.ioc] = { kind: 'domain', value: data.ioc, tags: data.tags, note: data.note, createdAt: 1, updatedAt: 1 };
    return { ok: true, annotation: store[data.ioc] };
  });
  document.body.innerHTML = '<section id="result-note" hidden></section>';
  syncNoteBlock({});
  await show('evil.com');
});

it('adds tags and text, then shows them', async () => {
  button(t('noteAdd')).click();
  button('False positive').click();
  const tag = root().querySelector<HTMLInputElement>('.note-tag-input')!;
  tag.value = 'Customer A';
  root().querySelector('textarea')!.value = 'INC-1042 <img src=x>';
  root().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  expect(store['evil.com']).toMatchObject({ tags: ['fp', 'Customer A'], note: 'INC-1042 <img src=x>' });
  expect([...root().querySelectorAll('.note-tag')].map((n) => n.textContent)).toEqual(['False positive', 'Customer A']);
  expect(root().querySelector('img')).toBeNull();
  setLang('tr');
  syncNoteBlock({ ioc: 'evil.com', iocKind: 'domain' });
  expect(button('Düzenle')).toBeTruthy();
});

it('keeps an open editor through redraws and refreshes, and drops it for another indicator', async () => {
  button(t('noteAdd')).click();
  root().querySelector('textarea')!.value = 'typing';
  await show('evil.com');
  refreshNoteBlock();
  await settle();
  expect(root().querySelector('textarea')!.value).toBe('typing');
  await show('other.com');
  expect(root().querySelector('textarea')).toBeNull();
});

it('ignores a late answer for the previous indicator', async () => {
  store['slow.com'] = { kind: 'domain', value: 'slow.com', tags: ['fp'], note: '', createdAt: 1, updatedAt: 1 };
  syncNoteBlock({ ioc: 'slow.com', iocKind: 'domain' });
  await show('other.com');
  expect(root().querySelector('.note-tag')).toBeNull();
});

it('keeps the text when the store is full, and deletes a note', async () => {
  full = true;
  button(t('noteAdd')).click();
  root().querySelector('textarea')!.value = 'important';
  root().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  expect(mocks.toast).toHaveBeenCalledWith(t('errorNotesFull'));
  expect(root().querySelector('textarea')!.value).toBe('important');
  full = false;
  root().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  button(t('noteEdit')).click();
  button(t('noteDelete')).click();
  await settle();
  expect(store['evil.com']).toBeTruthy();
  button(t('noteDeleteConfirm')).click();
  await settle();
  expect(store).toEqual({});
  expect(button(t('noteAdd'))).toBeTruthy();
});

it('brings unsaved text back after the popup was closed, until it is saved or cancelled', async () => {
  const reopen = async () => { syncNoteBlock({}); await show('evil.com'); };
  const type = (selector: string, value: string) => {
    const field = root().querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
  button(t('noteAdd')).click();
  button('False positive').click();
  type('.note-tag-input', 'Custo');
  type('textarea', 'half a no');
  await reopen();
  expect(root().querySelector('textarea')!.value).toBe('half a no');
  expect(root().querySelector<HTMLInputElement>('.note-tag-input')!.value).toBe('Custo');
  expect(root().querySelector('[data-tag=fp]')!.getAttribute('aria-pressed')).toBe('true');
  await show('other.com');
  expect(root().querySelector('textarea')).toBeNull();
  await show('evil.com');
  root().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  expect(store['evil.com']).toMatchObject({ tags: ['fp', 'Custo'], note: 'half a no' });
  expect(session).toEqual({});
  button(t('noteEdit')).click();
  type('textarea', 'changed');
  button(t('noteCancel')).click();
  await reopen();
  expect(root().querySelector('textarea')).toBeNull();
  expect(root().textContent).toContain('half a no');
});

it('never offers an empty editor while the stored note is unknown', async () => {
  store['kept.com'] = { kind: 'domain', value: 'kept.com', tags: [], note: 'OLD NOTE', createdAt: 1, updatedAt: 1 };
  const answer = mocks.send.getMockImplementation()!;
  let release!: () => void;
  mocks.send.mockImplementationOnce(() => new Promise((_, reject) => { release = () => reject(new Error('gone')); }));
  const same = () => syncNoteBlock({ ioc: 'kept.com', iocKind: 'domain' });
  same();
  same();
  expect(root().querySelector('button')).toBeNull();
  release();
  await settle();
  expect(root().textContent).toBe(t('noteLoadFailed'));
  expect(root().querySelector('button')).toBeNull();
  mocks.send.mockImplementation(answer);
  await show('kept.com');
  expect(root().textContent).toContain('OLD NOTE');
});

it('repaints an open editor in the new language and keeps the text', async () => {
  button(t('noteAdd')).click();
  const text = root().querySelector('textarea')!;
  text.value = 'typing';
  text.dispatchEvent(new Event('input', { bubbles: true }));
  setLang('tr');
  await show('evil.com');
  expect(button(t('noteSave'))).toBeTruthy();
  expect(root().querySelector('textarea')!.value).toBe('typing');
  expect(document.activeElement).toBe(root().querySelector('textarea'));
});

it('shows a newer note next to an old draft instead of replacing it unseen', async () => {
  const stored = (note: string, updatedAt: number): Annotation =>
    ({ kind: 'domain', value: 'evil.com', tags: [], note, createdAt: 1, updatedAt });
  const submit = async () => {
    root().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  };
  button(t('noteAdd')).click();
  const text = root().querySelector('textarea')!;
  text.value = 'my draft';
  text.dispatchEvent(new Event('input', { bubbles: true }));
  store['evil.com'] = stored('written in Options', 5);
  await submit();
  expect(store['evil.com'].note).toBe('written in Options');
  expect(root().querySelector('.note-conflict')!.textContent).toContain('written in Options');
  expect(root().querySelector('textarea')!.value).toBe('my draft');
  await submit();
  expect(store['evil.com'].note).toBe('my draft');

  // The same after the popup was closed in between.
  button(t('noteEdit')).click();
  root().querySelector('textarea')!.value = 'second draft';
  root().querySelector('textarea')!.dispatchEvent(new Event('input', { bubbles: true }));
  store['evil.com'] = stored('newer', 9);
  syncNoteBlock({});
  await show('evil.com');
  expect(root().querySelector('.note-conflict')!.textContent).toContain('newer');
});

it('counts near the limit, says when a paste is cut and suggests known tags', async () => {
  button(t('noteAdd')).click();
  const text = root().querySelector('textarea')!;
  expect(root().querySelector('datalist option')!.getAttribute('value')).toBe('APT');
  expect(root().querySelector('.note-counter')!.textContent).toBe('');
  text.value = 'x'.repeat(950);
  text.dispatchEvent(new Event('input', { bubbles: true }));
  expect(root().querySelector('.note-counter')!.textContent).toBe('950 of 1000 characters');
  text.setSelectionRange(950, 950);
  text.dispatchEvent(Object.assign(new Event('paste'), { clipboardData: { getData: () => 'y'.repeat(51) } }));
  expect(root().querySelector('.note-status')!.textContent).toContain('cut off');
});

it('has a place for the note of an indicator without a result', async () => {
  document.body.innerHTML = '<div id="note-slot"></div><section id="result-note" hidden></section><div id="result-card-body"></div>';
  showNoteWithoutResult('10.0.0.5');
  await settle();
  expect(root().closest('#note-slot')).not.toBeNull();
  expect(mocks.send).toHaveBeenCalledWith('GET_ANNOTATION', { iocKind: 'ip', ioc: '10.0.0.5' });
  await show('evil.com');
  expect(root().closest('#note-slot')).toBeNull();
});
