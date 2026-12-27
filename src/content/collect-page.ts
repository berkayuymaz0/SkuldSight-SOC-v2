// Popup isteğiyle sayfadaki tüm IoC'leri toplar (vurgulama ayarından bağımsız, sayfayı değiştirmez).

import { collectIocRanges } from '@/content/content-scan';
import { TextWalkInterrupted, textRuns } from '@/content/text-runs';
import { textMayContainIoc } from '@/shared/page-ioc';
import {
  COLLECT_FRAME_DEADLINE_MS,
  MAX_COLLECT_IOCS_PER_FRAME,
  MAX_COLLECT_TEXT_CHARS,
  MAX_PAGE_IOC_LEN,
  PAGE_COLLECT_PORT,
  pageIocKey,
  type PageCollectDone,
  type PageCollectMessage,
  type PageIoc,
} from '@/shared/scan/page-collect';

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

/** Re-reading a page that keeps changing must end some time. */
const MAX_ATTEMPTS = 3;

export async function collectPageIocs(
  root: Node = document,
  isCancelled: () => boolean = () => false,
): Promise<Pick<PageCollectDone, 'iocs' | 'truncated'>> {
  const deadline = performance.now() + COLLECT_FRAME_DEADLINE_MS;
  const all = new Map<string, PageIoc>();
  for (let attempt = 1; ; attempt++) {
    const found = new Map<string, PageIoc>();
    let interrupted = false;
    let truncated = true;
    try {
      truncated = await readPage(root, found, deadline, isCancelled);
    } catch (error) {
      if (!(error instanceof TextWalkInterrupted)) {
        throw error;
      }
      interrupted = true;
    }
    if (!truncated) {
      return { iocs: [...found.values()], truncated };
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
    if (!interrupted || attempt === MAX_ATTEMPTS || performance.now() > deadline || isCancelled()) {
      return { iocs: [...all.values()], truncated: true };
    }
  }
}

/** Fills `found`; true when something was left out. */
async function readPage(
  root: Node,
  found: Map<string, PageIoc>,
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
  return skipped;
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
      .catch(() => ({ iocs: [], truncated: true }))
      .then((collected) => post({ type: 'done', pageHost, ...collected }));
  });
}
