/** @vitest-environment happy-dom */
// Haberler: "Yeni" etiketi, okundu kaydının birleşmesi, orta tık ve arama.
import { beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const send = vi.hoisted(() => vi.fn());
vi.mock('@/ui/popup/helpers', async (original) => ({
  ...(await original<typeof import('@/ui/popup/helpers')>()),
  sendToBackground: send,
}));
import { uniqueNewsKey } from '@/shared/news-key';
import { NEWS_SOURCE_CATALOG } from '@/shared/news-sources';
import { dom, NEWS_READ_MAP_KEY, popupState } from '@/ui/popup/state';
import { applyNewsReadMapFromStorage, endNewsVisit, loadNews, renderNews } from './news';

const source = NEWS_SOURCE_CATALOG[0]!.name;
const item = (n: number, title = `News ${n}`) => ({ title, link: `https://n.example/${n}`, pubDate: '2026-12-01', source, summary: '' });
const badges = () => dom.newsList!.querySelectorAll('.news-item-badge-new').length;
const rows = () => Array.from(dom.newsList!.querySelectorAll('.news-item-title'), (n) => n.textContent);

async function load(...ids: number[]): Promise<void> {
  send.mockResolvedValue({ ok: true, items: ids.map((n) => item(n)) });
  await loadNews(true);
}

beforeEach(() => {
  fakeBrowser.reset();
  endNewsVisit();
  Object.assign(popupState, { activeTab: 'news', newsReadMap: {}, newsNewKeys: {}, newsSearchValue: '', lastNewsPayload: null });
  dom.newsList = document.createElement('ul');
  dom.newsEmpty = document.createElement('p');
  dom.newsUpdatedAt = document.createElement('p');
});

it('marks what came since the last visit, through refreshes, until the next visit', async () => {
  await load(1, 2);
  expect(badges()).toBe(0);
  endNewsVisit();
  await load(3, 1, 2);
  expect(badges()).toBe(1);
  await load(4, 3, 1, 2);
  expect(badges()).toBe(2);
  endNewsVisit();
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
