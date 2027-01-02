// Analist notu kaydının şeması ve IoC anahtarı.

import { z } from 'zod';

import { canonicalIp, detectIoc } from '@/core/ioc/detect';
import { cleanNote, cleanTags, type Annotation, type AnnotationKind } from '@/shared/annotations';

/** Scan input stops at 4,096 characters, but a URL's percent-encoding can triple them. */
const MAX_IOC_LEN = 12_300;

export const annotationKindSchema = z.enum(['ip', 'domain', 'url', 'file']);

export const annotationTargetSchema = z.object({
  iocKind: annotationKindSchema,
  ioc: z.string().trim().min(1).max(MAX_IOC_LEN),
});

/** One spelling per indicator, so every surface finds the same record. URL paths keep their case. */
export function annotationValue(kind: AnnotationKind, ioc: string): string {
  const value = ioc.trim();
  if (kind === 'ip') {
    return canonicalIp(value);
  }
  if (kind === 'url') {
    try {
      return new URL(value).href;
    } catch {
      return value;
    }
  }
  return value.toLowerCase().replace(/\.$/, '');
}

export function annotationKey(kind: AnnotationKind, ioc: string): string {
  return `${kind}:${annotationValue(kind, ioc)}`;
}

const timestampSchema = z.number().int().positive();

const annotationSchema = z.object({
  kind: annotationKindSchema,
  value: z.string().min(1).max(MAX_IOC_LEN),
  tags: z.array(z.string().max(1_000)).max(100),
  note: z.string().max(100_000),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

/** A usable record in its canonical form, or null. Also used for files the user imports. */
export function parseAnnotation(raw: unknown, now = Date.now()): Annotation | null {
  const parsed = annotationSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const { kind, value, tags, note, createdAt, updatedAt } = parsed.data;
  if (detectIoc(value).kind !== kind) {
    return null;
  }
  const record: Annotation = {
    kind,
    value: annotationValue(kind, value),
    tags: cleanTags(tags),
    note: cleanNote(note),
    // A time in the future would win every later comparison.
    createdAt: Math.min(createdAt, now),
    updatedAt: Math.min(updatedAt, now),
  };
  return record.tags.length || record.note ? record : null;
}
