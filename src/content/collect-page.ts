// Popup isteğiyle sayfadaki tüm IoC'leri toplar (vurgulama ayarından bağımsız, sayfayı değiştirmez).

import { collectIocRanges } from '@/content/content-scan';
import { isInsideOwnVtDecoration } from '@/content/own-ui';
import { TextWalkInterrupted, textRuns } from '@/content/text-runs';
import { registrableDomain, textMayContainIoc } from '@/shared/page-ioc';
import {
  COLLECT_FRAME_DEADLINE_MS,
  MAX_COLLECT_CVES,
  MAX_COLLECT_IOCS_PER_FRAME,
  MAX_COLLECT_LINKS_PER_FRAME,
  MAX_COLLECT_TEXT_CHARS,
  MAX_PAGE_IOC_LEN,
  PAGE_COLLECT_PORT,
  pageIocKey,
  type PageCollectDone,
  type PageCollectMessage,
  type PageCve,
  type PageIoc,
} from '@/shared/scan/page-collect';
import { findCveRanges, mayContainCve } from '@/shared/vulns';

const CHUNK_CHARS = 32_768;
/** Work this long, then let the page breathe. */
const SLICE_MS = 12;

/** Splits long text at whitespace, so no indicator is cut in half. */
export function* textChunks(text: string, size = CHUNK_CHARS): Generator<string> {
  let start = 0;
  while (start < text.length) {
    let end = start + size;
    if (end < text.length) {
      const rest = text.slice(end).search(/\s/);
      end = rest < 0 ? text.length : end + rest;
    }
    yield text.slice(start, end);
    start = end;
  }
}

function yieldToPage(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const cveList = (cves: ReadonlyMap<string, number>): PageCve[] =>
  [...cves].slice(0, MAX_COLLECT_CVES).map(([value, count]) => ({ value, count }));

/** Re-reading a page that keeps changing must end some time. */
const MAX_ATTEMPTS = 3;

export async function collectPageIocs(
  root: Node = document,
  isCancelled: () => boolean = () => false,
): Promise<Pick<PageCollectDone, 'iocs' | 'truncated'> & { cves: PageCve[] }> {
  const deadline = performance.now() + COLLECT_FRAME_DEADLINE_MS;
  const all = new Map<string, PageIoc>();
  const allCves = new Map<string, number>();
  for (let attempt = 1; ; attempt++) {
    const found = new Map<string, PageIoc>();
    const cves = new Map<string, number>();
    let interrupted = false;
    let truncated = true;
    try {
      truncated = await readPage(root, found, cves, deadline, isCancelled);
    } catch (error) {
      if (!(error instanceof TextWalkInterrupted)) {
        throw error;
      }
      interrupted = true;
    }
    if (!truncated) {
      return { iocs: [...found.values()], cves: cveList(cves), truncated };
    }
    // Not read to the end: what an earlier attempt saw still counts.
    for (const [key, ioc] of found) {
      const known = all.get(key);
      if (known) {
        known.count = Math.max(known.count, ioc.count);
      } else if (all.size < MAX_COLLECT_IOCS_PER_FRAME) {
        all.set(key, ioc);
      }
    }
    for (const [cve, count] of cves) {
      allCves.set(cve, Math.max(count, allCves.get(cve) ?? 0));
    }
    if (!interrupted || attempt === MAX_ATTEMPTS || performance.now() > deadline || isCancelled()) {
      return { iocs: [...all.values()], cves: cveList(allCves), truncated: true };
    }
  }
}

/** Fills `found`; true when something was left out. */
async function readPage(
  root: Node,
  found: Map<string, PageIoc>,
  cves: Map<string, number>,
  deadline: number,
  isCancelled: () => boolean,
): Promise<boolean> {
  let sliceStart = performance.now();
  let chars = 0;
  let skipped = false;

  for (const run of textRuns(root, CHUNK_CHARS)) {
    for (const chunk of textChunks(run.text)) {
      if (chars + chunk.length > MAX_COLLECT_TEXT_CHARS) {
        return true;
      }
      chars += chunk.length;
      for (const { kind, value } of textMayContainIoc(chunk) ? collectIocRanges(chunk) : []) {
        if (value.length > MAX_PAGE_IOC_LEN) {
          skipped = true;
          continue;
        }
        const key = pageIocKey({ kind, value });
        const known = found.get(key);
        if (known) {
          known.count += 1;
        } else if (found.size >= MAX_COLLECT_IOCS_PER_FRAME) {
          return true;
        } else {
          found.set(key, { kind, value, count: 1 });
        }
      }
      for (const { value } of mayContainCve(chunk) ? findCveRanges(chunk) : []) {
        cves.set(value, (cves.get(value) ?? 0) + 1);
      }
      const now = performance.now();
      if (now > deadline) {
        return true;
      }
      if (now - sliceStart > SLICE_MS) {
        await yieldToPage();
        if (isCancelled()) {
          return true;
        }
        sliceStart = performance.now();
      }
    }
  }
  return addLinkTargets(root, found, deadline) || skipped || cves.size > MAX_COLLECT_CVES;
}

/** `https://evil.com` in the text and `https://evil.com/` in the link are one address. */
function sameAddress(value: string): string {
  try {
    const url = new URL(value);
    return url.origin + url.pathname + url.search;
  } catch {
    return value;
  }
}

/** Where links to other sites lead, unless the text shows the address. True when some were left out. */
function addLinkTargets(root: Node, found: Map<string, PageIoc>, deadline: number): boolean {
  const own = registrableDomain(location.hostname);
  const shown = new Set([...found.values()].map(({ kind, value }) => (kind === 'url' ? sameAddress(value) : value)));
  let added = 0;
  for (const link of (root as ParentNode).querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (performance.now() > deadline) {
      return true;
    }
    const { protocol, hostname, pathname, search } = link;
    if (!/^https?:$/.test(protocol) || (own && registrableDomain(hostname) === own) || isInsideOwnVtDecoration(link)) {
      continue;
    }
    const target = sameAddress(link.href);
    const bareHost = pathname === '/' && !search;
    if (shown.has(target) || (bareHost && shown.has(hostname)) || target.length > MAX_PAGE_IOC_LEN) {
      continue;
    }
    shown.add(target);
    const [ioc] = collectIocRanges(target);
    if (ioc?.kind !== 'url') {
      continue;
    }
    if (added >= MAX_COLLECT_LINKS_PER_FRAME || found.size >= MAX_COLLECT_IOCS_PER_FRAME) {
      return true;
    }
    const key = pageIocKey(ioc);
    if (!found.has(key)) {
      found.set(key, { kind: 'url', value: ioc.value, count: 1, link: true });
      added += 1;
    }
  }
  return false;
}

let listening = false;

/** Answers the popup's collect port. Only extension pages can open one (`onConnect`, not external). */
export function registerPageCollectListener(): void {
  if (listening) {
    return;
  }
  listening = true;
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== PAGE_COLLECT_PORT || port.sender?.id !== chrome.runtime.id) {
      return;
    }
    let closed = false;
    port.onDisconnect.addListener(() => {
      closed = true;
    });
    const post = (message: PageCollectMessage): void => {
      if (!closed) {
        port.postMessage(message);
      }
    };
    post({ type: 'started' });
    const pageHost = window === window.top ? location.hostname : '';
    void collectPageIocs(document, () => closed)
      .catch(() => ({ iocs: [], cves: [], truncated: true }))
      .then((collected) => post({ type: 'done', pageHost, ...collected }));
  });
}
