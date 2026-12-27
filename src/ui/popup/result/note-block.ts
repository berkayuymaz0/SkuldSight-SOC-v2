// Sonuç kartındaki analist notu: gösterme ve yerinde düzenleme. Hükmü etkilemez.

import { detectIoc } from '@/core/ioc/detect';
import { lang, t } from '@/i18n';
import type { GetNoteTagsResponse, SaveAnnotationResponse } from '@/messaging/protocol';
import type { Annotation, AnnotationKind } from '@/shared/annotations';
import { normalizeIocInput } from '@/shared/core';
import { readNoteDraft, saveNoteDraft } from '@/ui/notes/note-draft';
import {
  noteButton,
  noteDate,
  renderNoteContent,
  renderNoteEditor,
  type NoteDraft,
  type NoteEditorState,
} from '@/ui/notes/note-view';
import { sendToBackground, showCopyToast } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';

interface Target {
  iocKind: AnnotationKind;
  ioc: string;
}

const KINDS: readonly string[] = ['ip', 'domain', 'url', 'file'];

let target: Target | null = null;
let annotation: Annotation | null = null;
/** Until the stored note is known, nothing may be written: saving replaces the whole record. */
let status: 'loading' | 'loaded' | 'failed' = 'loading';
let editing = false;
let editorLang = '';
/** Unsaved text; also kept for the browser session, since the popup closes on any click outside. */
let draft: NoteEditorState | null = null;
/** `updatedAt` of the note the open editor started from; 0 when there was none. */
let base = 0;
let knownTags: string[] = [];

function keepDraft(current: Target, state: NoteEditorState | null): void {
  const kept = state && { ...state, base };
  if (current === target) {
    draft = kept;
  }
  void saveNoteDraft(current, kept).catch((err) => logPopupError('popup:noteDraft', err));
}

const host = () => document.getElementById('result-note');

function paint(): void {
  const root = host();
  if (!root) {
    return;
  }
  root.hidden = !target;
  if (!target) {
    root.replaceChildren();
    return;
  }
  if (status !== 'loaded') {
    const note = document.createElement('p');
    note.className = 'note-status';
    note.textContent = status === 'failed' ? t('noteLoadFailed') : '';
    root.replaceChildren(note);
    return;
  }
  if (editing) {
    const current = target;
    editorLang = lang();
    root.replaceChildren(
      renderNoteEditor({
        initial: annotation,
        draft,
        onChange: (state) => keepDraft(current, state),
        onSave: (next) => void save(next),
        onCancel: () => {
          keepDraft(current, null);
          closeEditor();
        },
        onDelete: () => void remove(),
        confirmDelete: true,
        suggestedTags: knownTags,
        conflict: base !== (annotation?.updatedAt ?? 0),
      }),
    );
    return;
  }
  const edit = noteButton('result-foot-link note-edit', t(annotation ? 'noteEdit' : 'noteAdd'), () => {
    editing = true;
    base = annotation?.updatedAt ?? 0;
    paint();
    host()?.querySelector('textarea')?.focus();
  });
  if (!annotation) {
    root.replaceChildren(edit);
    return;
  }
  const foot = document.createElement('div');
  foot.className = 'note-foot';
  const date = document.createElement('span');
  date.textContent = noteDate(annotation);
  foot.append(date, edit);
  root.replaceChildren(...renderNoteContent(annotation), foot);
}

function closeEditor(): void {
  editing = false;
  paint();
  host()?.querySelector<HTMLButtonElement>('.note-edit')?.focus();
}

async function save(next: NoteDraft): Promise<void> {
  const current = target;
  if (!current) {
    return;
  }
  try {
    // A note that is already shown next to the draft may be replaced: the user saw it.
    const seen = annotation?.updatedAt ?? 0;
    const res = await sendToBackground<SaveAnnotationResponse>('SAVE_ANNOTATION', { ...current, ...next, base: seen });
    if (!res.ok && res.errorKey === 'errorNoteChanged') {
      if (current === target) {
        annotation = res.annotation;
        draft = { ...next, pendingTag: '', base };
        paint();
        host()?.querySelector('textarea')?.focus();
      }
      return;
    }
    if (!res.ok) {
      const full = res.errorKey === 'errorNotesFull';
      showCopyToast(t(full ? 'errorNotesFull' : 'noteSaveFailed'));
      return;
    }
    keepDraft(current, null);
    if (current === target) {
      annotation = res.annotation;
      closeEditor();
    }
    showCopyToast(t(res.annotation ? 'noteSaved' : 'noteDeleted'));
  } catch (err) {
    logPopupError('popup:noteSave', err);
    showCopyToast(t('noteSaveFailed'));
  }
}

async function remove(): Promise<void> {
  const current = target;
  if (!current) {
    return;
  }
  try {
    const res = await sendToBackground<{ ok: boolean }>('DELETE_ANNOTATION', current);
    if (!res.ok) {
      throw new Error('delete_failed');
    }
    keepDraft(current, null);
    if (current === target) {
      annotation = null;
      closeEditor();
    }
    showCopyToast(t('noteDeleted'));
  } catch (err) {
    logPopupError('popup:noteDelete', err);
    showCopyToast(t('noteSaveFailed'));
  }
}

async function load(restoreDraft = false): Promise<void> {
  const current = target;
  if (!current) {
    return;
  }
  if (status === 'failed') {
    status = 'loading';
  }
  try {
    const [res, kept, tags] = await Promise.all([
      sendToBackground<{ ok: boolean; annotation?: Annotation | null }>('GET_ANNOTATION', current),
      restoreDraft ? readNoteDraft(current).catch(() => null) : null,
      sendToBackground<GetNoteTagsResponse>('GET_NOTE_TAGS').catch(() => null),
    ]);
    if (!res.ok) {
      throw new Error('load_failed');
    }
    // An open editor keeps what the user is typing.
    if (current === target && !editing) {
      annotation = res.annotation ?? null;
      status = 'loaded';
      knownTags = tags?.tags ?? [];
      if (kept) {
        draft = kept;
        base = kept.base ?? annotation?.updatedAt ?? 0;
        editing = true;
      }
      paint();
    }
  } catch (err) {
    logPopupError('popup:noteLoad', err);
    if (current === target && !editing) {
      status = 'failed';
      paint();
    }
  }
}

/** The editor in the new language, with the text and the caret where they were. */
function repaintEditor(): void {
  const old = host()?.querySelector('textarea');
  const caret = old && old === document.activeElement ? [old.selectionStart, old.selectionEnd] as const : null;
  paint();
  if (caret) {
    const text = host()?.querySelector('textarea');
    text?.focus();
    text?.setSelectionRange(...caret);
  }
}

/** Called on every render of the card; reloads only when the indicator changes. */
export function syncNoteBlock(payload: { ioc?: string; iocKind?: string }): void {
  const root = host();
  if (root?.closest('#note-slot')) {
    document.getElementById('result-card-body')?.before(root);
  }
  syncTarget(payload);
}

/** A private address or a failed scan has no card, but it can have a note. */
export function showNoteWithoutResult(line: string): void {
  const { kind, value } = detectIoc(normalizeIocInput(line));
  const root = host();
  if (root) {
    document.getElementById('note-slot')?.append(root);
  }
  syncTarget({ ioc: value, iocKind: kind });
}

function syncTarget(payload: { ioc?: string; iocKind?: string }): void {
  const { ioc, iocKind } = payload;
  if (target && target.ioc === ioc && target.iocKind === iocKind) {
    // Same result again (a source answered, or the language changed).
    if (editing) {
      if (editorLang !== lang()) {
        repaintEditor();
      }
    } else if (status === 'failed') {
      void load(true);
    } else {
      paint();
    }
    return;
  }
  target = ioc && iocKind && KINDS.includes(iocKind) ? { ioc, iocKind: iocKind as AnnotationKind } : null;
  annotation = null;
  status = 'loading';
  editing = false;
  draft = null;
  host()?.replaceChildren();
  void load(true);
}

/** The notes changed elsewhere, e.g. in the settings page. */
export function refreshNoteBlock(): void {
  void load(status !== 'loaded');
}
