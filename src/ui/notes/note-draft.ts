// Kaydedilmemiş not taslağı — yalnız bellekte (chrome.storage.session), diske yazılmaz.

import type { NoteEditorState } from './note-view';

const PREFIX = 'skuldsightNoteDraft:';

interface Target {
  iocKind: string;
  ioc: string;
}

const keyOf = ({ iocKind, ioc }: Target): string => `${PREFIX}${iocKind}:${ioc}`;

function sessionArea(): chrome.storage.StorageArea | null {
  try {
    return chrome?.storage?.session ?? null;
  } catch {
    return null;
  }
}

/** Not debounced: the popup can close right after a keystroke. Null removes the draft. */
export async function saveNoteDraft(target: Target, state: NoteEditorState | null): Promise<void> {
  const key = keyOf(target);
  await (state ? sessionArea()?.set({ [key]: state }) : sessionArea()?.remove(key));
}

export async function readNoteDraft(target: Target): Promise<NoteEditorState | null> {
  const key = keyOf(target);
  const value = (await sessionArea()?.get(key))?.[key] as Partial<NoteEditorState> | undefined;
  if (!value || !Array.isArray(value.tags) || typeof value.note !== 'string') {
    return null;
  }
  return {
    tags: value.tags.filter((tag) => typeof tag === 'string'),
    note: value.note,
    pendingTag: typeof value.pendingTag === 'string' ? value.pendingTag : '',
    base: typeof value.base === 'number' ? value.base : undefined,
  };
}
