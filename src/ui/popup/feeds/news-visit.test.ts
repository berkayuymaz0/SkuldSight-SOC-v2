/** @vitest-environment happy-dom */
// Haberler: "Yeni" etiketi, okundu kaydının birleşmesi, orta tık ve arama.
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const send = vi.hoisted(() => vi.fn());
vi.mock('@/ui/popup/helpers', async (original) => ({
  ...(await original<typeof import('@/ui/popup/helpers')>()),
  sendToBackground: send,
}));
import { setLang } from '@/i18n';
import { uniqueNewsKey } from '@/shared/news-key';
import { NEWS_SOURCE_CATALOG } from '@/shared/news-sources';
import { dom, NEWS_READ_MAP_KEY, popupState } from '@/ui/popup/state';
import { applyNewsReadMapFromStorage, endNewsVisit, loadNews, NEWS_VISIT_GAP_MS, renderNews } from './news';
import { formatNewsDateRelative } from './shared';

const source = NEWS_SOURCE_CATALOG[0]!.name;
const item = (n: number, title = `News ${n}`) => ({ title, link: `https://n.example/${n}`, pubDate: '2026-12-01', source, summary: '' });
const badges = () => dom.newsList!.querySelectorAll('.news-item-badge-new').length;
const rows = () => Array.from(dom.newsList!.querySelectorAll('.news-item-title'), (n) => n.textContent);

/** Leaves the tab and returns after the gap. */
function later(): void {
  endNewsVisit();
  const now = Date.now() + NEWS_VISIT_GAP_MS + 1;
  vi.spyOn(Date, 'now').mockReturnValue(now);
}

async function load(...ids: number[]): Promise<void> {
  send.mockResolvedValue({ ok: true, items: ids.map((n) => item(n)) });
  await loadNews(true);
}

beforeEach(() => {
  vi.restoreAllMocks();
  endNewsVisit();
  fakeBrowser.reset();
  Object.assign(popupState, { activeTab: 'news', newsReadMap: {}, newsNewKeys: {}, newsSearchValue: '', lastNewsPayload: null });
  dom.newsList = document.createElement('ul');
  dom.newsEmpty = document.createElement('p');
  dom.newsUpdatedAt = document.createElement('p');
});

it('marks what came since the last visit, through refreshes, until the next visit', async () => {
  await load(1, 2);
  expect(badges()).toBe(0);
  later();
  await load(3, 1, 2);
  expect(badges()).toBe(1);
  await load(4, 3, 1, 2);
  expect(badges()).toBe(2);
  // Reading one closes the popup; coming back soon is the same visit.
  endNewsVisit();
  await load(4, 3, 1, 2);
  expect(badges()).toBe(2);
  later();
  await load(4, 3, 1, 2);
  expect(badges()).toBe(0);
});

it('keeps read marks made in another open panel', async () => {
  await load(1, 2);
  const other = uniqueNewsKey(item(2));
  await chrome.storage.local.set({ [NEWS_READ_MAP_KEY]: { [other]: true } });
  dom.newsList!.querySelector('a')!.dispatchEvent(new MouseEvent('auxclick', { button: 1 }));
  await vi.waitFor(async () => {
    const saved = (await chrome.storage.local.get(NEWS_READ_MAP_KEY))[NEWS_READ_MAP_KEY];
    expect(saved).toEqual({ [other]: true, [uniqueNewsKey(item(1))]: true });
  });
});

it('shows a read mark that arrives from storage', async () => {
  await load(1);
  applyNewsReadMapFromStorage({ [uniqueNewsKey(item(1))]: true });
  expect(dom.newsList!.querySelector('.news-item')?.classList.contains('is-read')).toBe(true);
});

it('finds Turkish letters and source names', () => {
  const payload = { ok: true, items: [item(1, 'İstanbul saldırısı'), item(2, 'KIRMIZI alarm')] };
  for (const [query, found] of [['istanbul', ['İstanbul saldırısı']], ['kırmızı', ['KIRMIZI alarm']], ['ISTANBUL', ['İstanbul saldırısı']]] as const) {
    popupState.newsSearchValue = query;
    renderNews(payload as never);
    expect(rows()).toEqual(found);
  }
  popupState.newsSearchValue = source;
  renderNews(payload as never);
  expect(rows()).toHaveLength(2);
});

it('shows the saved list while the sources are still answering', async () => {
  await chrome.storage.local.set({ vtNewsCache: [item(1)], vtNewsFetchedAt: 5 });
  let answer!: (value: unknown) => void;
  send.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  const loading = loadNews(false);
  await vi.waitFor(() => expect(rows()).toEqual(['News 1']));
  answer({ ok: true, items: [item(2), item(1)] });
  await loading;
  expect(rows()).toEqual(['News 2', 'News 1']);
  expect(badges()).toBe(1);
});

it('says how long ago recent items came out', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  setLang('en');
  expect(formatNewsDateRelative('2026-12-27T11:55:00Z', now)).toBe('5 minutes ago');
  expect(formatNewsDateRelative('Sun, 27 Dec 2026 09:00:00 GMT', now)).toBe('3 hours ago');
  expect(formatNewsDateRelative('2026-12-25T11:55:00Z', now)).toBe('');
  // No time given: "12 hours ago" would be invented.
  expect(formatNewsDateRelative('2026-12-27', now)).toBe('');
});
