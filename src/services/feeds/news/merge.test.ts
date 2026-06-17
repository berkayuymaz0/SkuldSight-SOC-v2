import { describe, expect, it } from 'vitest';

import type { FeedItem } from '@/services/storage';

import { dedupeNewsItems, mergeNewsFeedItems } from '@/services/feeds/rss';

function item(source: string, title: string, pubDate: string, link = 'https://example.com/x'): FeedItem {
  return { source, title, pubDate, link: `${link}/${title}` };
}

describe('mergeNewsFeedItems', () => {
  it('keeps recent items from each source instead of global-only cap', () => {
    const merged = mergeNewsFeedItems(
      [
        ...Array.from({ length: 10 }, (_, i) =>
          item('Alpha', `a${i}`, `2026-06-${String(18 - i).padStart(2, '0')}T12:00:00Z`),
        ),
        ...Array.from({ length: 10 }, (_, i) =>
          item('Beta', `b${i}`, `2026-06-${String(10 - i).padStart(2, '0')}T12:00:00Z`),
        ),
      ],
      3,
      20,
    );
    const alpha = merged.filter((row) => row.source === 'Alpha');
    const beta = merged.filter((row) => row.source === 'Beta');
    expect(alpha).toHaveLength(3);
    expect(beta).toHaveLength(3);
  });

  it('dedupes by link and title', () => {
    const merged = dedupeNewsItems([
      item('Alpha', 'dup', '2026-06-18T12:00:00Z', 'https://example.com/same'),
      item('Alpha', 'dup', '2026-06-17T12:00:00Z', 'https://example.com/same'),
    ]);
    expect(merged).toHaveLength(1);
  });

  it('dedupes by shared link via uniqueNewsKey', () => {
    const merged = dedupeNewsItems([
      { source: 'Alpha', title: 'title-a', link: 'https://example.com/post', pubDate: '2026-06-18T12:00:00Z' },
      { source: 'Alpha', title: 'title-b', link: 'https://example.com/post', pubDate: '2026-06-17T12:00:00Z' },
    ]);
    expect(merged).toHaveLength(1);
  });

  it('respects maxTotal cap', () => {
    const merged = mergeNewsFeedItems(
      Array.from({ length: 30 }, (_, i) =>
        item('Alpha', `a${i}`, `2026-06-${String(18 - (i % 18)).padStart(2, '0')}T12:00:00Z`),
      ),
      10,
      12,
    );
    expect(merged.length).toBeLessThanOrEqual(12);
  });
});
