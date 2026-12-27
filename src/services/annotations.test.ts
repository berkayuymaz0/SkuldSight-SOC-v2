// Not kayıtları: anahtar eşitliği, sınırlar, eşzamanlı yazım, içe aktarma ve yetki matrisi.

import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import { annotationKey } from '@/core/schemas/annotation';
import { MESSAGE_CONTEXT_MATRIX } from '@/messaging/sender-guards';
import { MAX_ANNOTATIONS, MAX_NOTE_LEN } from '@/shared/annotations';
import {
  clearAnnotations,
  deleteAnnotation,
  getAnnotation,
  importAnnotations, listAnnotationTags, readNoteMarks,
  listAnnotations,
  saveAnnotation,
} from './annotations';

const save = (ioc: string, note = 'x', tags: string[] = []) =>
  saveAnnotation({ iocKind: 'domain', ioc, note, tags });
const row = (value: string, updatedAt: number, note = 'imported') =>
  ({ kind: 'domain', value, tags: [], note, createdAt: 1, updatedAt });

beforeEach(() => fakeBrowser.reset());

describe('annotationKey', () => {
  it('gives one key per indicator and keeps the case of URL paths', () => {
    expect(annotationKey('ip', '2001:0DB8::0001')).toBe(annotationKey('ip', '2001:db8::1'));
    expect(annotationKey('domain', 'Evil.COM.')).toBe('domain:evil.com');
    expect(annotationKey('file', 'ABCD')).toBe('file:abcd');
    expect(annotationKey('url', 'HTTPS://Evil.com/Path')).toBe('url:https://evil.com/Path');
    expect(annotationKey('url', 'https://evil.com/path')).not.toBe(annotationKey('url', 'https://evil.com/Path'));
  });
});

describe('saveAnnotation', () => {
  it('cleans the input, keeps the creation time and removes an emptied record', async () => {
    const first = await save('evil.com', `  ${'n'.repeat(2000)}`, [' FP ', 'fp', 'Müşteri  A', '']);
    expect(first).toMatchObject({ ok: true, annotation: { value: 'evil.com', tags: ['fp', 'Müşteri A'] } });
    const created = (await getAnnotation('domain', 'EVIL.com'))!;
    expect(created.note).toHaveLength(MAX_NOTE_LEN);
    await save('evil.com', 'second');
    expect(await getAnnotation('domain', 'evil.com')).toMatchObject({ note: 'second', createdAt: created.createdAt });
    expect(await save('evil.com', ' ')).toEqual({ ok: true, annotation: null });
    expect(await listAnnotations()).toEqual([]);
  });

  it('keeps every record when saves overlap', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => save(`h${i}.evil.com`)));
    expect(await listAnnotations()).toHaveLength(20);
    await deleteAnnotation('domain', 'h1.evil.com');
    expect(await listAnnotations()).toHaveLength(19);
    await clearAnnotations();
    expect(await listAnnotations()).toEqual([]);
  });

  it('refuses a new record when full, but still edits an old one', async () => {
    const full = Object.fromEntries(Array.from({ length: MAX_ANNOTATIONS }, (_, i) =>
      [`domain:h${i}.evil.com`, row(`h${i}.evil.com`, 5)]));
    await chrome.storage.local.set({ vtAnnotations: full });
    expect(await save('new.evil.com')).toEqual({ ok: false, errorKey: 'errorNotesFull' });
    expect(await save('h1.evil.com', 'edited')).toMatchObject({ ok: true });
    expect((await importAnnotations([row('another.evil.com', 9)], false)).overflow).toBe(1);
    expect(await getAnnotation('domain', 'another.evil.com')).toBeNull();
    expect(await listAnnotations()).toHaveLength(MAX_ANNOTATIONS);
  });

  it('does not read a record through an inherited name', async () => {
    expect(await getAnnotation('domain', '__proto__')).toBeNull();
  });
});

describe('importAnnotations', () => {
  it('counts first, then merges with the newer edit winning', async () => {
    await chrome.storage.local.set({ vtAnnotations: {
      'domain:old.com': row('old.com', 10, 'mine'),
      'domain:new.com': row('new.com', 30, 'mine'),
    } });
    const rows = [
      row('old.com', 20), row('new.com', 20), row('fresh.com', 20), row('Fresh.com', 25, 'latest'),
      { kind: 'ip', value: 'not an ip', tags: [], note: 'x', createdAt: 1, updatedAt: 1 },
      { kind: 'domain', value: 'empty.com', tags: [], note: '', createdAt: 1, updatedAt: 1 },
      null, 'text',
    ];
    const summary = { added: 1, updated: 1, unchanged: 1, invalid: 4, overflow: 0 };
    expect(await importAnnotations(rows, true)).toEqual(summary);
    expect(await listAnnotations()).toHaveLength(2);
    expect(await importAnnotations(rows, false)).toEqual(summary);
    expect((await getAnnotation('domain', 'old.com'))!.note).toBe('imported');
    expect((await getAnnotation('domain', 'new.com'))!.note).toBe('mine');
    expect((await getAnnotation('domain', 'fresh.com'))!.note).toBe('latest');
  });

  it('does not let a future time win forever', async () => {
    await importAnnotations([row('evil.com', Date.now() + 1e10)], false);
    expect((await getAnnotation('domain', 'evil.com'))!.updatedAt).toBeLessThanOrEqual(Date.now());
  });
});

it('refuses to replace a note that changed after the user started writing', async () => {
  const target = { iocKind: 'domain' as const, ioc: 'evil.com', tags: [] };
  const first = await saveAnnotation({ ...target, note: 'mine', base: 0 });
  const seen = first.ok ? first.annotation!.updatedAt : 0;
  expect(await saveAnnotation({ ...target, note: 'old draft', base: seen - 1 }))
    .toMatchObject({ ok: false, errorKey: 'errorNoteChanged', annotation: { note: 'mine' } });
  expect((await getAnnotation('domain', 'evil.com'))!.note).toBe('mine');
  expect(await saveAnnotation({ ...target, note: 'newer', base: seen })).toMatchObject({ ok: true });
});

it('answers for many rows at once and lists own tags by use', async () => {
  await saveAnnotation({ iocKind: 'domain', ioc: 'a.com', tags: ['fp', 'APT'], note: '' });
  await saveAnnotation({ iocKind: 'domain', ioc: 'b.com', tags: [], note: 'text only' });
  await saveAnnotation({ iocKind: 'ip', ioc: '1.2.3.4', tags: ['Client', 'APT'], note: '' });
  expect(await readNoteMarks([
    { iocKind: 'domain', ioc: 'A.com' }, { iocKind: 'domain', ioc: 'none.com' }, { iocKind: 'domain', ioc: 'b.com' },
  ])).toEqual(['fp', null, '']);
  expect(await listAnnotationTags()).toEqual(['APT', 'Client']);
});

it('lets a content script ask for one record only', () => {
  const allowed = Object.keys(MESSAGE_CONTEXT_MATRIX).filter(
    (type) => /ANNOTATION|NOTE_/.test(type) && MESSAGE_CONTEXT_MATRIX[type]!.includes('content'),
  );
  expect(allowed).toEqual(['GET_ANNOTATION']);
});
