// Bir sekmenin tüm çerçevelerinden IoC toplar.

import {
  COLLECT_QUIET_MS,
  COLLECT_TOTAL_TIMEOUT_MS,
  mergeCollectedFrames,
  PAGE_COLLECT_PORT,
  pageCollectMessageSchema,
  type CollectedPage,
  type PageCollectDone,
} from '@/shared/scan/page-collect';

/**
 * One port reaches the content script of every frame. Null when no frame answered: not an
 * HTTPS page, a browser page, or a tab opened before the extension was updated.
 */
export function collectFromTab(tabId: number): Promise<CollectedPage | null> {
  const port = chrome.tabs.connect(tabId, { name: PAGE_COLLECT_PORT });
  return new Promise((resolve) => {
    const done: PageCollectDone[] = [];
    let started = 0;
    let settled = false;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(quietTimer);
      clearTimeout(totalTimer);
      port.disconnect();
      if (started === 0) {
        resolve(null);
        return;
      }
      const page = mergeCollectedFrames(done);
      resolve({ ...page, truncated: page.truncated || done.length < started });
    };
    const totalTimer = setTimeout(finish, COLLECT_TOTAL_TIMEOUT_MS);
    port.onMessage.addListener((raw: unknown) => {
      const parsed = pageCollectMessageSchema.safeParse(raw);
      if (!parsed.success) {
        return;
      }
      if (parsed.data.type === 'started') {
        started += 1;
      } else {
        done.push(parsed.data);
      }
      clearTimeout(quietTimer);
      if (done.length >= started) {
        // Another frame may still be about to answer.
        quietTimer = setTimeout(finish, COLLECT_QUIET_MS);
      }
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      finish();
    });
  });
}
