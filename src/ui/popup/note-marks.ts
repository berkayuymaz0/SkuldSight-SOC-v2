// Liste satırlarında "bu göstergenin notu var" işareti. Bütün satırlar tek mesajla sorulur.

import { detectIoc } from '@/core/ioc/detect';
import { t } from '@/i18n';
import type { GetNoteMarksPayload, GetNoteMarksResponse } from '@/messaging/protocol';
import { tagLabel } from '@/shared/annotations';
import { normalizeIocInput } from '@/shared/core';
import { sendToBackground } from '@/ui/popup/helpers';
import { logPopupError } from '@/ui/popup/helpers/safe-log';

type Target = GetNoteMarksPayload['targets'][number];

/** The background accepts this many rows per question. */
const CHUNK = 2_000;

const targets = new WeakMap<HTMLElement, Target>();
let queued = false;

/** `slot` shows the mark when the indicator in `text` has a note. */
export function markNote(slot: HTMLElement, text: string): void {
  const { kind, value } = detectIoc(normalizeIocInput(text));
  if (kind === 'unknown') {
    return;
  }
  targets.set(slot, { iocKind: kind, ioc: value });
  slot.dataset.noteSlot = '';
  refreshNoteMarks();
}

/** Rows drawn in one go share one question. */
export function refreshNoteMarks(): void {
  if (queued) {
    return;
  }
  queued = true;
  setTimeout(() => {
    queued = false;
    void paintMarks().catch((err) => logPopupError('popup:noteMarks', err));
  }, 0);
}

async function paintMarks(): Promise<void> {
  const slots = [...document.querySelectorAll<HTMLElement>('[data-note-slot]')].filter((slot) => targets.has(slot));
  for (let at = 0; at < slots.length; at += CHUNK) {
    const part = slots.slice(at, at + CHUNK);
    const res = await sendToBackground<GetNoteMarksResponse>('GET_NOTE_MARKS', {
      targets: part.map((slot) => targets.get(slot)!),
    });
    if (!res?.ok) {
      return;
    }
    part.forEach((slot, i) => paintMark(slot, res.marks[i] ?? null));
  }
}

function paintMark(slot: HTMLElement, tag: string | null): void {
  slot.querySelector(':scope > .note-mark')?.remove();
  // The row's own label replaces its content for screen readers.
  const row = slot.closest('button');
  if (tag === null) {
    row?.removeAttribute('aria-description');
    return;
  }
  const mark = document.createElement('span');
  mark.className = 'note-mark';
  mark.textContent = tag ? tagLabel(tag, t) : t('noteMark');
  mark.title = t('noteMarkTitle');
  row?.setAttribute('aria-description', `${t('noteMarkTitle')}: ${mark.textContent}`);
  slot.append(mark);
}
