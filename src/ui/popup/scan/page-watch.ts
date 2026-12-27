// Okunan sayfadan ayrılınca haber verir. Adres okumaz, bu yüzden "tabs" izni gerekmez.

export interface WatchedTab {
  id: number;
  windowId: number;
}

let watched: WatchedTab | null = null;
/** The tab moved on to another document, so going back to it does not help. */
let reloaded = false;
let away = false;
/** `settled`: the page in front has loaded, so it can be read. */
type Notify = (stale: boolean, settled: boolean) => void;
let notify: Notify = () => {};
let bound = false;

/** Starts over with the tab that is being read; earlier changes no longer count. */
export function watchPage(tab: WatchedTab | null, onChange: Notify): void {
  watched = tab;
  reloaded = false;
  away = false;
  notify = onChange;
  if (bound) {
    return;
  }
  bound = true;
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    if (watched && windowId === watched.windowId) {
      away = tabId !== watched.id;
      notify(away || reloaded, true);
    }
  });
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (!watched || tabId !== watched.id) {
      return;
    }
    if (change.status === 'loading') {
      reloaded = true;
      notify(true, false);
    } else if (change.status === 'complete') {
      notify(away || reloaded, !away);
    }
  });
}
