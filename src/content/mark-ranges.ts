// Sayfada işaretlenecek aralıklar: taranabilir IoC'ler ve Heimdal açıkken CVE numaraları.

import { cs, type MarkKind } from '@/content/state';
import { collectIocRanges, textMayContainIoc } from '@/shared/page-ioc';
import { findCveRanges, mayContainCve } from '@/shared/vulns';

export interface MarkRange {
  start: number;
  end: number;
  value: string;
  kind: MarkKind;
}

/** Cheap gate before the text is searched. */
export function textMayHoldMark(text: string): boolean {
  return textMayContainIoc(text) || (cs.contentIocKinds.cve && mayContainCve(text));
}

/** A CVE inside another indicator, such as an advisory's address, belongs to that one. */
export function collectMarkRanges(text: string): MarkRange[] {
  const iocs: MarkRange[] = collectIocRanges(text);
  if (!cs.contentIocKinds.cve) {
    return iocs;
  }
  const cves = findCveRanges(text)
    .filter((cve) => !iocs.some((ioc) => cve.start < ioc.end && ioc.start < cve.end))
    .map((cve): MarkRange => ({ ...cve, kind: 'cve' }));
  return [...iocs, ...cves].sort((a, b) => a.start - b.start);
}
