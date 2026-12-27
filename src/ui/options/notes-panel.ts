// Options "Notlar" sekmesi: arama, düzenleme, silme, JSON dışa/içe aktarma.

import { lang, pluralKey } from '@/i18n';
import { sendMessage } from '@/messaging/protocol';
import {
  ANNOTATION_EXPORT_FORMAT,
  MAX_ANNOTATIONS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  isPresetTag,
  tagLabel,
  type Annotation,
} from '@/shared/annotations';
import { iocKindLabel } from '@/shared/ioc';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { noteButton, noteDate, renderNoteContent, renderNoteEditor, type NoteEditorState } from '@/ui/notes/note-view';

import { showConfirm } from './confirm-dialog';
import { showToast, t } from './settings/shared';
import { getActiveOptionsTab, onOptionsTabChange } from './tabs';

const PAGE_SIZE = 50;

let notes: Annotation[] = [];
let visibleRows = PAGE_SIZE;
/** Open editors by record; the value is the unsaved text, null while nothing was typed. */
const editing = new Map<string, NoteEditorState | null>();

/** Records that changed on another surface while their editor was open here. */
const changedElsewhere = new Set<string>();

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const keyOf = (note: Annotation) => `${note.kind}:${note.value}`;

function fail(err: unknown): void {
  console.error('[SkuldSight:options:notes]', err instanceof Error ? err.name : 'Error');
  showToast(t('optNotesFailed'), 'error');
}

/** The background answers `{ ok: false }` when it refuses; that must not look like success. */
function assertOk<T extends { ok: boolean }>(res: T): Extract<T, { ok: true }> {
  if (!res?.ok) {
    throw new Error('refused');
  }
  return res as Extract<T, { ok: true }>;
}

/** Same letters for every spelling of i, so "incident" finds "Incident" in Turkish too. */
const fold = (text: string) => text.toLowerCase().replaceAll('i\u0307', 'i').replaceAll('ı', 'i');

/** Plain text for a ticket: indicator, tags, note. */
export function notesAsText(rows: readonly Annotation[]): string {
  return rows
    .map((note) => [
      note.value,
      note.tags.length ? `${t('noteTagsLabel')}: ${note.tags.map((tag) => tagLabel(tag, t)).join(', ')}` : '',
      note.note,
    ].filter(Boolean).join('\n'))
    .join('\n\n');
}

async function copyNotes(rows: readonly Annotation[]): Promise<void> {
  await navigator.clipboard.writeText(notesAsText(rows));
  showToast(t(pluralKey('optNotesCopied', rows.length), { n: rows.length }));
}

function filteredNotes(): Annotation[] {
  const query = (byId<HTMLInputElement>('notes-search')?.value ?? '').trim();
  const wanted = fold(query);
  const tag = byId<HTMLSelectElement>('notes-tag')?.value ?? '';
  return notes.filter(
    (note) =>
      (!tag || note.tags.includes(tag)) &&
      (!query ||
        [note.value, note.note, ...note.tags.map((id) => tagLabel(id, t))].some((text) =>
          fold(text).includes(wanted),
        )),
  );
}

function renderRow(note: Annotation): HTMLLIElement {
  const row = document.createElement('li');
  row.className = 'notes-row';
  row.dataset.key = keyOf(note);
  const head = document.createElement('div');
  head.className = 'notes-row-head';
  const value = document.createElement('span');
  value.className = 'notes-value';
  value.textContent = note.value;
  const meta = document.createElement('span');
  meta.className = 'notes-meta';
  meta.textContent = `${iocKindLabel(note.kind, t)} · ${noteDate(note)}`;
  head.append(value, meta);
  row.append(head);

  const target = { iocKind: note.kind, ioc: note.value };
  const remove = async (): Promise<void> => {
    const ok = await showConfirm({
      title: t('optNotesDeleteTitle'),
      body: t('optNotesDeleteBody', { value: note.value }),
      confirmLabel: t('noteDelete'),
      danger: true,
    });
    if (!ok) {
      return;
    }
    try {
      assertOk(await sendMessage('DELETE_ANNOTATION', target));
      editing.delete(keyOf(note));
      showToast(t('noteDeleted'));
      await loadNotes();
    } catch (err) {
      fail(err);
    }
  };

  if (editing.has(keyOf(note))) {
    row.append(
      renderNoteEditor({
        initial: note,
        draft: editing.get(keyOf(note)),
        conflict: changedElsewhere.has(keyOf(note)),
        suggestedTags: [...new Set(notes.flatMap(({ tags }) => tags))].filter((tag) => !isPresetTag(tag)),
        onChange: (state) => editing.set(keyOf(note), state),
        onCancel: () => {
          changedElsewhere.delete(keyOf(note));
          editing.delete(keyOf(note));
          paintList();
          focusRowButton(note);
        },
        onSave: (draft) => {
          void sendMessage('SAVE_ANNOTATION', { ...target, ...draft, base: note.updatedAt })
            .then(async (res) => {
              if (!res.ok && res.errorKey === 'errorNoteChanged') {
                const { annotation } = res;
                editing.set(keyOf(note), { ...draft, pendingTag: '' });
                changedElsewhere.add(keyOf(note));
                notes = notes.map((other) => (keyOf(other) === keyOf(note) ? annotation : other));
                paintList();
                rowOf(note)?.querySelector('textarea')?.focus();
                return;
              }
              changedElsewhere.delete(keyOf(note));
              const { annotation } = assertOk(res);
              editing.delete(keyOf(note));
              // Saving without tags and text removes the record.
              showToast(t(annotation ? 'noteSaved' : 'noteDeleted'));
              await loadNotes();
              focusRowButton(note);
            })
            .catch(fail);
        },
        onDelete: () => void remove(),
      }),
    );
    return row;
  }
  const actions = document.createElement('div');
  actions.className = 'note-actions';
  const edit = noteButton('btn btn-secondary btn-small', t('noteEdit'), () => {
    editing.set(keyOf(note), null);
    paintList();
    rowOf(note)?.querySelector('textarea')?.focus();
  });
  edit.setAttribute('aria-label', `${t('noteEdit')}: ${note.value}`);
  const del = noteButton('btn btn-secondary btn-small', t('noteDelete'), () => void remove());
  del.setAttribute('aria-label', `${t('noteDelete')}: ${note.value}`);
  const copy = noteButton('btn btn-secondary btn-small', t('collectCopy'), () => void copyNotes([note]).catch(fail));
  copy.setAttribute('aria-label', `${t('collectCopy')}: ${note.value}`);
  actions.append(edit, copy, del);
  row.append(...renderNoteContent(note), actions);
  return row;
}

function rowOf(note: Annotation): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('.notes-row')].find((el) => el.dataset.key === keyOf(note));
}

function focusRowButton(note: Annotation): void {
  rowOf(note)?.querySelector('button')?.focus();
}

function paintList(): void {
  const list = byId('notes-list');
  const count = byId('notes-count');
  if (!list || !count) {
    return;
  }
  const shown = filteredNotes();
  list.replaceChildren(...shown.slice(0, visibleRows).map(renderRow));
  if (!notes.length) {
    count.textContent = t('optNotesEmpty');
  } else if (!shown.length) {
    count.textContent = t('optNotesNoMatch');
  } else if (shown.length < notes.length) {
    count.textContent = t('optNotesCountFiltered', { shown: shown.length, n: notes.length });
  } else {
    count.textContent = t(pluralKey('optNotesCount', notes.length), { n: notes.length });
  }
  byId('btn-notes-more')!.hidden = shown.length <= visibleRows;
  byId<HTMLButtonElement>('btn-notes-copy')!.disabled = !shown.length;
  byId<HTMLButtonElement>('btn-notes-export')!.disabled = !notes.length;
  byId<HTMLButtonElement>('btn-notes-clear')!.disabled = !notes.length;
}

function paintTagFilter(): void {
  const select = byId<HTMLSelectElement>('notes-tag');
  if (!select) {
    return;
  }
  const current = select.value;
  const tags = [...new Set(notes.flatMap((note) => note.tags))].sort((a, b) =>
    tagLabel(a, t).localeCompare(tagLabel(b, t), lang()),
  );
  select.replaceChildren(
    ...['', ...tags].map((tag) => {
      const option = document.createElement('option');
      option.value = tag;
      option.textContent = tag ? tagLabel(tag, t) : t('optNotesAllTags');
      return option;
    }),
  );
  select.value = tags.includes(current) ? current : '';
}

function paint(): void {
  paintTagFilter();
  paintList();
}

const fetchNotes = async (): Promise<Annotation[]> =>
  assertOk(await sendMessage('LIST_ANNOTATIONS')).annotations;

async function loadNotes(): Promise<void> {
  notes = await fetchNotes();
  paint();
}

async function exportNotes(): Promise<void> {
  // Asked again: the list on screen stands still while an editor is open.
  const file = { format: ANNOTATION_EXPORT_FORMAT, version: 1, annotations: await fetchNotes() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `skuldsight-notes-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** The rows of an exported file, or null when it is something else. */
export function readNotesFile(text: string): unknown[] | null {
  try {
    const file = JSON.parse(text) as { format?: unknown; annotations?: unknown } | null;
    const rows = file?.format === ANNOTATION_EXPORT_FORMAT ? file.annotations : null;
    return Array.isArray(rows) && rows.length <= MAX_IMPORT_ROWS ? rows : null;
  } catch {
    return null;
  }
}

async function importNotes(file: File): Promise<void> {
  if (file.size > MAX_IMPORT_BYTES) {
    showToast(t('optNotesImportTooBig'), 'error');
    return;
  }
  const rows = readNotesFile(await file.text());
  if (!rows) {
    showToast(t('optNotesImportBad'), 'error');
    return;
  }
  const { summary } = assertOk(await sendMessage('IMPORT_ANNOTATIONS', { rows, dryRun: true }));
  const { added, updated, unchanged, invalid, overflow } = summary;
  if (overflow) {
    showToast(t('optNotesImportFull', { n: overflow, max: MAX_ANNOTATIONS }), 'error');
    return;
  }
  if (!added && !updated) {
    showToast(t('optNotesImportNothing', { unchanged, invalid }), 'warn');
    return;
  }
  const ok = await showConfirm({
    title: t('optNotesImportTitle'),
    body: t('optNotesImportBody', { added, updated, unchanged, invalid }),
    confirmLabel: t('optNotesImport'),
  });
  if (!ok) {
    return;
  }
  const done = assertOk(await sendMessage('IMPORT_ANNOTATIONS', { rows, dryRun: false })).summary;
  if (done.overflow) {
    showToast(t('optNotesImportFull', { n: done.overflow, max: MAX_ANNOTATIONS }), 'error');
    return;
  }
  const n = done.added + done.updated;
  showToast(t(pluralKey('optNotesImported', n), { n }));
  await loadNotes();
}

async function clearNotes(): Promise<void> {
  const ok = await showConfirm({
    title: t('optNotesClearTitle'),
    body: t('optNotesClearBody', { n: (await fetchNotes()).length }),
    confirmLabel: t('optNotesClear'),
    danger: true,
  });
  if (!ok) {
    return;
  }
  assertOk(await sendMessage('CLEAR_ANNOTATIONS'));
  editing.clear();
  showToast(t('optNotesCleared'));
  await loadNotes();
}

export function bindNotesPanel(): void {
  const resetAndPaint = (): void => {
    visibleRows = PAGE_SIZE;
    paintList();
  };
  byId('notes-search')?.addEventListener('input', resetAndPaint);
  byId('notes-tag')?.addEventListener('change', resetAndPaint);
  byId('btn-notes-more')?.addEventListener('click', () => {
    visibleRows += PAGE_SIZE;
    paintList();
  });
  byId('btn-notes-copy')?.addEventListener('click', () => void copyNotes(filteredNotes()).catch(fail));
  byId('btn-notes-export')?.addEventListener('click', () => void exportNotes().catch(fail));
  byId('btn-notes-clear')?.addEventListener('click', () => void clearNotes().catch(fail));
  const file = byId<HTMLInputElement>('notes-file');
  byId('btn-notes-import')?.addEventListener('click', () => file?.click());
  file?.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (chosen) {
      void importNotes(chosen).catch(fail);
    }
  });
  window.addEventListener('beforeunload', (event) => {
    if ([...editing.values()].some((state) => state !== null)) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  onOptionsTabChange((tab) => {
    if (tab === 'notes') {
      void loadNotes().catch(fail);
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || getActiveOptionsTab() !== 'notes') {
      return;
    }
    // An open editor keeps what the user is typing.
    if (changes[STORAGE_KEYS.annotations] && !editing.size) {
      void loadNotes().catch(fail);
    }
    if (changes.vtUiLang) {
      setTimeout(() => {
        if (!editing.size) {
          paint();
        }
      }, 0);
    }
  });
}
