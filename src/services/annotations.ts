// Analist notlarının tek yazarı (service worker). Yazımlar ortak yerel veri kuyruğundan geçer.

import { annotationKey, annotationValue, parseAnnotation } from '@/core/schemas/annotation';
import { enqueueLocalDataWrite } from '@/services/analytics';
import { storageGet, storageSet } from '@/services/storage';
import {
  cleanNote,
  cleanTags,
  isPresetTag,
  MAX_ANNOTATIONS,
  type Annotation,
  type AnnotationImportSummary,
  type AnnotationKind,
} from '@/shared/annotations';
import { STORAGE_KEYS } from '@/shared/storage-keys';

type AnnotationMap = Record<string, Annotation>;

const KEY = STORAGE_KEYS.annotations;

async function readMap(): Promise<AnnotationMap> {
  const raw = (await storageGet([KEY]))[KEY];
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as AnnotationMap) } : {};
}

/** Runs a change in the shared write queue and hands back what it returns. */
async function changeMap<T>(change: (map: AnnotationMap) => { result: T; write: boolean }): Promise<T> {
  let out: { value: T } | undefined;
  await enqueueLocalDataWrite(async () => {
    const map = await readMap();
    const { result, write } = change(map);
    if (write) {
      await storageSet({ [KEY]: map });
    }
    out = { value: result };
  });
  return out!.value;
}

export async function getAnnotation(kind: AnnotationKind, ioc: string): Promise<Annotation | null> {
  const map = await readMap();
  const key = annotationKey(kind, ioc);
  return Object.hasOwn(map, key) ? parseAnnotation(map[key]) : null;
}

/** One storage read for a whole list of rows; null where there is no note. */
export async function readNoteMarks(
  targets: ReadonlyArray<{ iocKind: AnnotationKind; ioc: string }>,
): Promise<Array<string | null>> {
  const map = await readMap();
  return targets.map(({ iocKind, ioc }) => {
    const key = annotationKey(iocKind, ioc);
    const record = Object.hasOwn(map, key) ? parseAnnotation(map[key]) : null;
    return record && (record.tags[0] ?? '');
  });
}

/** Own tags, the most used first; the preset ones are always offered anyway. */
export async function listAnnotationTags(): Promise<string[]> {
  const uses = new Map<string, number>();
  for (const { tags } of await listAnnotations()) {
    for (const tag of tags) {
      if (!isPresetTag(tag)) uses.set(tag, (uses.get(tag) ?? 0) + 1);
    }
  }
  return [...uses].sort((a, b) => b[1] - a[1]).map(([tag]) => tag);
}

/** Newest edit first. */
export async function listAnnotations(): Promise<Annotation[]> {
  return Object.values(await readMap())
    .map((record) => parseAnnotation(record))
    .filter((record): record is Annotation => record !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export type SaveAnnotationResult =
  | { ok: true; annotation: Annotation | null }
  | { ok: false; errorKey: 'errorNotesFull' }
  | { ok: false; errorKey: 'errorNoteChanged'; annotation: Annotation };

/** Saving without tags and text removes the record. A full store refuses; nothing is evicted. */
export async function saveAnnotation(input: {
  iocKind: AnnotationKind;
  ioc: string;
  tags: string[];
  note: string;
  base?: number;
}): Promise<SaveAnnotationResult> {
  const key = annotationKey(input.iocKind, input.ioc);
  const tags = cleanTags(input.tags);
  const note = cleanNote(input.note);
  return changeMap<SaveAnnotationResult>((map) => {
    const existing = Object.hasOwn(map, key) ? map[key] : undefined;
    const current = existing && input.base !== undefined ? parseAnnotation(existing) : null;
    if (current && current.updatedAt !== input.base) {
      return { result: { ok: false, errorKey: 'errorNoteChanged', annotation: current }, write: false };
    }
    if (!tags.length && !note) {
      delete map[key];
      return { result: { ok: true, annotation: null }, write: !!existing };
    }
    if (!existing && Object.keys(map).length >= MAX_ANNOTATIONS) {
      return { result: { ok: false, errorKey: 'errorNotesFull' }, write: false };
    }
    const now = Date.now();
    const annotation: Annotation = {
      kind: input.iocKind,
      value: annotationValue(input.iocKind, input.ioc),
      tags,
      note,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    map[key] = annotation;
    return { result: { ok: true, annotation }, write: true };
  });
}

export async function deleteAnnotation(kind: AnnotationKind, ioc: string): Promise<void> {
  const key = annotationKey(kind, ioc);
  await changeMap((map) => {
    const write = Object.hasOwn(map, key);
    delete map[key];
    return { result: undefined, write };
  });
}

export async function clearAnnotations(): Promise<void> {
  await enqueueLocalDataWrite(() => storageSet({ [KEY]: {} }));
}

/** Merges records; the newer edit wins. `dryRun` only counts, for the confirmation. */
export async function importAnnotations(
  rows: readonly unknown[],
  dryRun: boolean,
): Promise<AnnotationImportSummary> {
  return changeMap((map) => {
    const summary: AnnotationImportSummary = { added: 0, updated: 0, unchanged: 0, invalid: 0, overflow: 0 };
    const incoming = new Map<string, Annotation>();
    for (const row of rows) {
      const record = parseAnnotation(row);
      if (!record) {
        summary.invalid += 1;
        continue;
      }
      const key = annotationKey(record.kind, record.value);
      const other = incoming.get(key);
      if (!other || other.updatedAt < record.updatedAt) {
        incoming.set(key, record);
      }
    }
    for (const [key, record] of incoming) {
      const existing = Object.hasOwn(map, key) ? map[key] : undefined;
      if (existing && existing.updatedAt >= record.updatedAt) {
        summary.unchanged += 1;
        continue;
      }
      summary[existing ? 'updated' : 'added'] += 1;
      map[key] = record;
    }
    summary.overflow = Math.max(0, Object.keys(map).length - MAX_ANNOTATIONS);
    const write = !dryRun && !summary.overflow && summary.added + summary.updated > 0;
    return { result: summary, write };
  });
}
