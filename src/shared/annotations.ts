// Analist notu ve etiketleri: sınırlar, hazır etiketler ve dışa aktarma biçimi (UI + SW ortak).

export const MAX_ANNOTATIONS = 2_000;
export const MAX_NOTE_LEN = 1_000;
export const MAX_TAGS = 10;
export const MAX_TAG_LEN = 40;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
/** Rows in one import file, valid or not. */
export const MAX_IMPORT_ROWS = 10_000;
export const ANNOTATION_EXPORT_FORMAT = 'skuldsight-notes';

/** Stored by id and shown in the user's language; every other tag is plain text. */
export const PRESET_TAGS = ['fp', 'confirmed', 'watching', 'internal'] as const;

export type AnnotationKind = 'ip' | 'domain' | 'url' | 'file';

export interface Annotation {
  kind: AnnotationKind;
  value: string;
  tags: string[];
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface AnnotationImportSummary {
  added: number;
  updated: number;
  /** Already here, with the same or a newer edit. */
  unchanged: number;
  invalid: number;
  /** Records above the limit; nothing is imported then. */
  overflow: number;
}

export function isPresetTag(tag: string): boolean {
  return (PRESET_TAGS as readonly string[]).includes(tag);
}

export function tagLabel(tag: string, translate: (key: string) => string): string {
  return isPresetTag(tag) ? translate(`noteTag_${tag}`) : tag;
}

/** Trims, drops repeats (ignoring case) and applies the limits. */
export function cleanTags(tags: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of tags) {
    const tag = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LEN).trim();
    const key = tag.toLowerCase();
    if (tag && !seen.has(key)) {
      seen.set(key, isPresetTag(key) ? key : tag);
    }
  }
  return [...seen.values()].slice(0, MAX_TAGS);
}

/** Line breaks stay; other control characters go. */
export function cleanNote(note: string): string {
  return note
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, MAX_NOTE_LEN);
}
