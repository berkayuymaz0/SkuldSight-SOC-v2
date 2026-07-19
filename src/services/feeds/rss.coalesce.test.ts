// getNewsPayload / fetchNewsFeedNow in-flight coalescing.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, unknown> = {};

vi.mock('@/services/storage', () => ({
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
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    for (const key of Object.keys(store)) {
      delete store[key];
    }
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
});
