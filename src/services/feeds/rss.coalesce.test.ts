// getNewsPayload / fetchNewsFeedNow in-flight coalescing.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, unknown> = {};

vi.mock('@/services/storage', () => ({
  storageSet: vi.fn(async (patch: Record<string, unknown>) => { Object.assign(store, patch); }),
  localStorage: {
    getItem: vi.fn(async (key: string) => (key in store ? store[key] : null)),
    setItem: vi.fn(async (key: string, value: unknown) => {
      store[key] = value;
    }),
  },
}));

vi.mock('@/services/notifications', () => ({
  APP_NAME: 'Test',
  showNotification: vi.fn(),
}));

vi.mock('@/services/settings/uimode', () => ({
  isNotifyNewsEnabled: () => false,
}));

const fetchCatalogFeedText = vi.fn();

vi.mock('./news/fetch', () => ({
  fetchCatalogFeedText: (...args: unknown[]) => fetchCatalogFeedText(...args),
}));

vi.mock('./news/preferences', async () => {
  const shared = await import('@/shared/news-sources');
  return {
    getNewsSourcePrefs: vi.fn(async () => ({
      order: ['bleepingcomputer'],
      disabled: shared.NEWS_SOURCE_CATALOG.filter((s) => s.id !== 'bleepingcomputer').map(
        (s) => s.id,
      ),
    })),
    resolveActiveNewsSources: shared.resolveActiveNewsSources,
    defaultNewsSourcePrefs: shared.defaultNewsSourcePrefs,
    sanitizeNewsSourcePrefs: shared.sanitizeNewsSourcePrefs,
  };
});

describe('news fetch coalescing', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    for (const key of Object.keys(store)) {
      delete store[key];
    }
    const { getNewsSourcePrefs } = await import('./news/preferences');
    const { NEWS_SOURCE_CATALOG } = await import('@/shared/news-sources');
    vi.mocked(getNewsSourcePrefs).mockResolvedValue({ order: ['bleepingcomputer'],
      disabled: NEWS_SOURCE_CATALOG.filter(s => s.id !== 'bleepingcomputer').map(s => s.id) });
  });

  it('shares one in-flight network fetch across concurrent getNewsPayload(true)', async () => {
    let resolveFetch!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
      resolveFetch = resolve;
    });
    fetchCatalogFeedText.mockImplementation(() => pending);

    const { getNewsPayload, getActiveNewsSources } = await import('./rss');
    const sources = await getActiveNewsSources();
    expect(sources.map((s) => s.id)).toEqual(['bleepingcomputer']);

    const p1 = getNewsPayload(true);
    const p2 = getNewsPayload(true);

    await vi.waitFor(() => {
      expect(fetchCatalogFeedText).toHaveBeenCalledTimes(1);
    });

    resolveFetch(`<?xml version="1.0"?>
<rss version="2.0"><channel>
  <item>
    <title>Coalesce</title>
    <link>https://example.com/c</link>
    <pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate>
    <description>Body</description>
  </item>
</channel></rss>`);

    const [a, b] = await Promise.all([p1, p2]);
    expect(fetchCatalogFeedText).toHaveBeenCalledTimes(1);
    expect(a.items).toHaveLength(1);
    expect(b.items).toHaveLength(1);
    expect(a.items[0]?.title).toBe('Coalesce');
    expect(b.items[0]?.title).toBe('Coalesce');
  });
  it('does not resurrect captured cached items after all sources are disabled', async () => {
    const { getNewsPayload, NEWS_CACHE_KEY, NEWS_CACHE_AT_KEY } = await import('./rss');
    const { getNewsSourcePrefs } = await import('./news/preferences');
    const { NEWS_SOURCE_CATALOG } = await import('@/shared/news-sources');
    store[NEWS_CACHE_KEY] = [{ title: 'Old', link: 'https://example.com/old', pubDate: '', source: 'BleepingComputer' }];
    store[NEWS_CACHE_AT_KEY] = Date.now() - 1_000_000;
    vi.mocked(getNewsSourcePrefs).mockResolvedValue({ order: [], disabled: NEWS_SOURCE_CATALOG.map(s => s.id) });
    expect((await getNewsPayload(true)).items).toEqual([]);
    expect(store[NEWS_CACHE_KEY]).toEqual([]);
  });
  it('does not coalesce different source preferences or let old requests overwrite new cache', async () => {
    const { getNewsPayload, NEWS_CACHE_KEY } = await import('./rss');
    const { getNewsSourcePrefs } = await import('./news/preferences');
    const { NEWS_SOURCE_CATALOG } = await import('@/shared/news-sources');
    let resolveOld!: (value: string) => void;
    fetchCatalogFeedText.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    const oldRequest = getNewsPayload(true);
    await vi.waitFor(() => expect(fetchCatalogFeedText).toHaveBeenCalledTimes(1));
    vi.mocked(getNewsSourcePrefs).mockResolvedValue({ order: ['krebsonsecurity'],
      disabled: NEWS_SOURCE_CATALOG.filter(s => s.id !== 'krebsonsecurity').map(s => s.id) });
    const xml = (title: string) => `<rss><channel><item><title>${title}</title><link>https://example.com/${title}</link></item></channel></rss>`;
    fetchCatalogFeedText.mockResolvedValue(xml('Current'));
    const newRequest = getNewsPayload(true);
    await vi.waitFor(() => expect(fetchCatalogFeedText).toHaveBeenCalledTimes(2));
    expect((await newRequest).items[0]?.source).toBe('Krebs on Security');
    resolveOld(xml('Obsolete'));
    expect((await oldRequest).items.every(item => item.source === 'Krebs on Security')).toBe(true);
    expect((store[NEWS_CACHE_KEY] as Array<{ title: string }>)[0]?.title).toBe('Current');
  });
  it('settles after source preferences toggle away and back during refresh validation', async () => {
    const { getNewsPayload } = await import('./rss');
    const { getNewsSourcePrefs } = await import('./news/preferences');
    const { NEWS_SOURCE_CATALOG } = await import('@/shared/news-sources');
    const prefs = (id: string) => ({ order: [id], disabled: NEWS_SOURCE_CATALOG.filter(s => s.id !== id).map(s => s.id) });
    const a = prefs('bleepingcomputer');
    vi.mocked(getNewsSourcePrefs).mockResolvedValue(a)
      .mockResolvedValueOnce(a).mockResolvedValueOnce(a).mockResolvedValueOnce(prefs('krebsonsecurity'));
    fetchCatalogFeedText.mockResolvedValue('<rss><channel><item><title>Current</title><link>https://example.com/current</link></item></channel></rss>');
    expect((await getNewsPayload(true)).items[0]?.title).toBe('Current');
    expect(fetchCatalogFeedText).toHaveBeenCalledTimes(2);
  });
  it('keeps usable cached stories when HTTP 200 contains an HTML challenge page', async () => {
    const { getNewsPayload, NEWS_CACHE_KEY } = await import('./rss');
    store[NEWS_CACHE_KEY] = [{ title: 'Old', link: 'https://example.com/old', pubDate: '', source: 'BleepingComputer' }];
    fetchCatalogFeedText.mockResolvedValue('<html><body>Please log in</body></html>');
    const result = await getNewsPayload(true);
    expect(result.items[0]?.title).toBe('Old');
    expect(result.warning).toContain('invalid RSS/Atom response');
    expect(result.failedSources).toHaveLength(1);
  });
  it('accepts RSS with trailing cache HTML comments after </rss>', async () => {
    const { getNewsPayload } = await import('./rss');
    const { NEWS_SOURCE_CATALOG } = await import('@/shared/news-sources');
    const { getNewsSourcePrefs } = await import('./news/preferences');
    const prefs = {
      order: ['krebsonsecurity'],
      disabled: NEWS_SOURCE_CATALOG.filter((s) => s.id !== 'krebsonsecurity').map((s) => s.id),
    };
    vi.mocked(getNewsSourcePrefs).mockResolvedValue(prefs);
    fetchCatalogFeedText.mockResolvedValue(
      '<?xml version="1.0"?><rss><channel><item><title>Krebs</title><link>https://krebsonsecurity.com/a</link></item></channel></rss>\n<!--\nServed by W3 Total Cache\n-->',
    );
    const result = await getNewsPayload(true);
    expect(result.warning).toBeFalsy();
    expect(result.items[0]?.title).toBe('Krebs');
    expect(result.items[0]?.source).toBe('Krebs on Security');
  });
  it.each(['<rss><channel/></rss>', '<?xml version="1.0"?><!-- empty --><feed xmlns="http://www.w3.org/2005/Atom"/>'])('accepts an authoritative empty feed: %s', async xml => {
    const { getNewsPayload, NEWS_CACHE_KEY } = await import('./rss');
    store[NEWS_CACHE_KEY] = [{ title: 'Old', link: 'https://example.com/old', pubDate: '', source: 'BleepingComputer' }];
    fetchCatalogFeedText.mockResolvedValue(xml);
    expect((await getNewsPayload(true)).items).toEqual([]);
    expect(store[NEWS_CACHE_KEY]).toEqual([]);
  });

  it('still names a failed source while the list comes from the cache', async () => {
    const { getNewsPayload } = await import('./rss');
    const { feedSourceNameFromUrl, NEWS_SOURCE_CATALOG } = await import('@/shared/news-sources');
    const { url } = NEWS_SOURCE_CATALOG.find(({ id }) => id === 'bleepingcomputer')!;
    const source = feedSourceNameFromUrl(url);
    store.vtNewsCache = [{ title: 'Old', link: 'https://e.example/1', pubDate: '2026-01-01', source }];
    fetchCatalogFeedText.mockRejectedValue(new Error('down'));
    expect((await getNewsPayload(true)).failedSources).toEqual([source]);
    const cached = await getNewsPayload(false);
    expect(cached).toMatchObject({ cached: true, failedSources: [source] });
    expect(fetchCatalogFeedText).toHaveBeenCalledOnce();
  });
});
