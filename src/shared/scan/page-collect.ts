// Sayfadan toplu IoC toplama: content script ile popup arasındaki port sözleşmesi ve birleştirme.

import { z } from 'zod';

import { isCve } from '@/shared/vulns';

import { isCommonOrOwnDomain } from './common-domains';

export const PAGE_COLLECT_PORT = 'skuldsight-collect';
export const MAX_COLLECT_IOCS_PER_FRAME = 500;
export const MAX_COLLECT_TEXT_CHARS = 2 * 1024 * 1024;
/** A frame reports what it has by then; the popup waits a little longer for it. */
export const COLLECT_FRAME_DEADLINE_MS = 2_500;
export const COLLECT_TOTAL_TIMEOUT_MS = 3_500;
export const COLLECT_QUIET_MS = 200;
/** Across all frames: the list stays usable and a hostile page cannot flood the popup. */
export const MAX_COLLECT_IOCS_TOTAL = 1_000;
/** Link targets per frame that the text does not show; the text itself comes first. */
export const MAX_COLLECT_LINKS_PER_FRAME = 200;
/** The longest value a scan accepts; the collector leaves longer ones out. */
export const MAX_PAGE_IOC_LEN = 4_096;

const pageIocSchema = z.object({
  kind: z.enum(['ip', 'domain', 'url', 'file']),
  value: z.string().min(1).max(MAX_PAGE_IOC_LEN),
  count: z.number().int().positive().max(1_000_000),
  /** Only the target of a link; the page text does not show it. */
  link: z.literal(true).optional(),
});

/** CVE numbers are looked up in Heimdal, never scanned, so they travel apart from the indicators. */
export const MAX_COLLECT_CVES = 200;
const pageCveSchema = z.object({
  value: z.string().refine(isCve),
  count: z.number().int().positive().max(1_000_000),
});
export type PageCve = z.infer<typeof pageCveSchema>;

export const pageCollectMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started') }),
  z.object({
    type: z.literal('done'),
    /** Host of the top document; empty from nested frames. */
    pageHost: z.string().max(253),
    truncated: z.boolean(),
    iocs: z.array(pageIocSchema).max(MAX_COLLECT_IOCS_PER_FRAME),
    /** Missing from a page that was open before the extension was updated. */
    cves: z.array(pageCveSchema).max(MAX_COLLECT_CVES).optional(),
  }),
]);

export type PageIoc = z.infer<typeof pageIocSchema>;
export type PageCollectMessage = z.infer<typeof pageCollectMessageSchema>;
export type PageCollectDone = Extract<PageCollectMessage, { type: 'done' }>;

export interface CollectedIoc extends PageIoc {
  key: string;
  /** "Select all" leaves it out: a well-known service or the page's own site. */
  common: boolean;
}

export interface CollectedPage {
  /** Host of the top document; empty when it did not answer. */
  pageHost: string;
  items: CollectedIoc[];
  cves: PageCve[];
  truncated: boolean;
}

export function pageIocKey(ioc: Pick<PageIoc, 'kind' | 'value'>): string {
  return `${ioc.kind}:${ioc.value}`;
}

/** Joins the answers of all frames into one list, in page order. */
export function mergeCollectedFrames(frames: readonly PageCollectDone[]): CollectedPage {
  const pageHost = frames.find((frame) => frame.pageHost)?.pageHost ?? '';
  // The top document first: its order is the one the reader sees.
  const ordered = [...frames].sort((a, b) => Number(!!b.pageHost) - Number(!!a.pageHost));
  const byKey = new Map<string, CollectedIoc>();
  let truncated = frames.some((frame) => frame.truncated);
  for (const ioc of ordered.flatMap((frame) => frame.iocs)) {
    const key = pageIocKey(ioc);
    const known = byKey.get(key);
    if (known) {
      known.count += ioc.count;
      // Another frame shows it as text.
      if (!ioc.link) delete known.link;
    } else if (byKey.size >= MAX_COLLECT_IOCS_TOTAL) {
      truncated = true;
    } else {
      byKey.set(key, { ...ioc, key, common: isCommonOrOwnDomain(ioc.kind, ioc.value, pageHost) });
    }
  }
  const cves = new Map<string, PageCve>();
  for (const { value, count } of ordered.flatMap((frame) => frame.cves ?? [])) {
    cves.set(value, { value, count: count + (cves.get(value)?.count ?? 0) });
  }
  return { pageHost, items: [...byKey.values()], cves: [...cves.values()], truncated };
}
