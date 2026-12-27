// Not ve etiketlerin gösterimi ve düzenleme formu (popup ve Options ortak). Yalnız textContent.

import { lang, t } from '@/i18n';
import {
  cleanTags,
  isPresetTag,
  MAX_NOTE_LEN,
  MAX_TAG_LEN,
  MAX_TAGS,
  PRESET_TAGS,
  tagLabel,
  type Annotation,
} from '@/shared/annotations';

export interface NoteDraft {
  tags: string[];
  note: string;
}

/** Everything typed so far, the tag that is not added yet included. */
export interface NoteEditorState extends NoteDraft {
  pendingTag: string;
  /** `updatedAt` of the note this text started from; 0 when there was none. */
  base?: number;
}

/** From here on the editor says how much room is left. */
const COUNTER_FROM = MAX_NOTE_LEN - 100;

let idSeq = 0;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function noteButton(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export function noteDate(annotation: Annotation): string {
  return new Date(annotation.updatedAt).toLocaleDateString(lang(), { dateStyle: 'medium' });
}

/** Tags and text, read-only. */
export function renderNoteContent(annotation: Annotation): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (annotation.tags.length) {
    const list = el('ul', 'note-tags');
    list.setAttribute('aria-label', t('noteTagsLabel'));
    list.append(...annotation.tags.map((tag) => el('li', 'note-tag', tagLabel(tag, t))));
    parts.push(list);
  }
  if (annotation.note) {
    parts.push(el('p', 'note-text', annotation.note));
  }
  return parts;
}

export interface NoteEditorOptions {
  initial: Annotation | null;
  /** Unsaved text from before; wins over `initial`. */
  draft?: NoteEditorState | null;
  onChange?: (state: NoteEditorState) => void;
  onSave: (draft: NoteDraft) => void;
  onCancel: () => void;
  onDelete?: () => void;
  /** Ask once more on the button itself, where no dialog follows. */
  confirmDelete?: boolean;
  /** Tags used on other notes. */
  suggestedTags?: readonly string[];
  /** `initial` was saved elsewhere after this draft was started: both are shown. */
  conflict?: boolean;
}

export function renderNoteEditor(options: NoteEditorOptions): HTMLFormElement {
  const id = `note-editor-${++idSeq}`;
  let tags = [...(options.draft ?? options.initial)?.tags ?? []];

  const form = el('form', 'note-editor');
  const presets = el('div', 'note-tags');
  presets.setAttribute('role', 'group');
  presets.setAttribute('aria-label', t('noteTagsLabel'));
  const status = el('p', 'note-status');
  status.setAttribute('aria-live', 'polite');

  const tagInput = el('input', 'note-tag-input');
  tagInput.type = 'text';
  tagInput.maxLength = MAX_TAG_LEN;
  tagInput.value = options.draft?.pendingTag ?? '';
  tagInput.placeholder = t('noteTagInput');
  tagInput.setAttribute('aria-label', t('noteTagInput'));

  if (options.suggestedTags?.length) {
    const known = el('datalist', '');
    known.id = `${id}-tags`;
    known.append(...options.suggestedTags.map((tag) => {
      const option = document.createElement('option');
      option.value = tag;
      return option;
    }));
    tagInput.setAttribute('list', known.id);
    form.append(known);
  }

  const counter = el('p', 'note-counter');
  const paintCounter = (): void => {
    const used = text.value.length;
    counter.textContent = used >= COUNTER_FROM ? t('noteCounter', { used, max: MAX_NOTE_LEN }) : '';
  };
  const changed = (): void => {
    paintCounter();
    options.onChange?.({ tags, note: text.value, pendingTag: tagInput.value });
  };
  const setTags = (next: string[]): boolean => {
    const clean = cleanTags(next);
    const full = next.length > MAX_TAGS;
    status.textContent = full ? t('noteTagsFull', { n: MAX_TAGS }) : '';
    if (!full) {
      tags = clean;
      paintTags();
      changed();
    }
    return !full;
  };

  function paintTags(): void {
    presets.replaceChildren(
      ...PRESET_TAGS.map((tag) => {
        const on = tags.includes(tag);
        const chip = noteButton('note-tag note-tag--toggle', tagLabel(tag, t), () => {
          setTags(on ? tags.filter((other) => other !== tag) : [...tags, tag]);
          presets.querySelector<HTMLButtonElement>(`[data-tag="${tag}"]`)?.focus();
        });
        chip.dataset.tag = tag;
        chip.setAttribute('aria-pressed', String(on));
        return chip;
      }),
      ...tags
        .filter((tag) => !isPresetTag(tag))
        .map((tag) => {
          const chip = noteButton('note-tag note-tag--remove', `${tag} ×`, () => {
            setTags(tags.filter((other) => other !== tag));
            tagInput.focus();
          });
          chip.setAttribute('aria-label', t('noteTagRemove', { tag }));
          return chip;
        }),
    );
  }

  const addTag = (): void => {
    if (tagInput.value.trim() && setTags([...tags, tagInput.value])) {
      tagInput.value = '';
      changed();
    }
  };
  tagInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      addTag();
    }
  });
  const tagRow = el('div', 'note-tag-row');
  tagRow.append(tagInput, noteButton('btn btn-secondary btn-small', t('noteTagAdd'), addTag));

  const label = el('label', 'note-label', t('noteTextLabel'));
  label.htmlFor = `${id}-text`;
  const text = el('textarea', 'note-input');
  text.id = `${id}-text`;
  text.rows = 3;
  text.maxLength = MAX_NOTE_LEN;
  text.value = (options.draft ?? options.initial)?.note ?? '';

  // `maxLength` cuts a long paste without a word.
  text.addEventListener('paste', (e) => {
    const pasted = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n').length;
    const kept = text.value.length - (text.selectionEnd - text.selectionStart);
    status.textContent = kept + pasted > MAX_NOTE_LEN ? t('noteCut', { max: MAX_NOTE_LEN }) : '';
  });

  const actions = el('div', 'note-actions');
  const save = el('button', 'btn btn-primary btn-small', t('noteSave'));
  save.type = 'submit';
  actions.append(save, noteButton('btn btn-secondary btn-small', t('noteCancel'), options.onCancel));
  if (options.initial && options.onDelete) {
    const onDelete = options.onDelete;
    let asked = !options.confirmDelete;
    const remove = noteButton('btn btn-danger btn-small', t('noteDelete'), () => {
      if (asked) {
        onDelete();
        return;
      }
      asked = true;
      remove.textContent = t('noteDeleteConfirm');
      status.textContent = t('noteDeleteHint');
    });
    remove.addEventListener('blur', () => {
      if (options.confirmDelete && asked) {
        asked = false;
        remove.textContent = t('noteDelete');
        status.textContent = '';
      }
    });
    actions.append(remove);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    // A tag typed but not added yet is meant to be saved too.
    if (tagInput.value.trim() && !setTags([...tags, tagInput.value])) {
      return;
    }
    options.onSave({ tags, note: text.value });
  });
  form.addEventListener('input', changed);
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      options.onCancel();
    }
  });

  if (options.conflict) {
    const other = el('div', 'note-conflict');
    other.setAttribute('role', 'status');
    other.append(
      el('p', 'note-status', t(options.initial ? 'noteChangedElsewhere' : 'noteDeletedElsewhere')),
      ...(options.initial ? renderNoteContent(options.initial) : []),
    );
    form.append(other);
  }
  paintTags();
  paintCounter();
  form.append(presets, tagRow, label, text, counter, status, actions);
  return form;
}
