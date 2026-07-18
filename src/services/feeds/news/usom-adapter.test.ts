import { describe, expect, it } from 'vitest';

import type { UsomItem } from '@/services/storage';

import {
  mapUsomItemToFeedItem,
  mapUsomItemsToFeedItems,
  stripUsomHtmlToSummary,
  usomIncidentPublicUrl,
  USOM_NEWS_MAX_ITEMS,
  USOM_NEWS_SOURCE_NAME,
} from './usom-adapter';

function sample(partial: Partial<UsomItem> = {}): UsomItem {
  return {
    id: 42,
    slug: 'tr-26-0001',
    title: 'Sample USOM alert',
    desc: '<p>First <b>paragraph</b> of the alert.</p>',
    date: '2026-07-18',
    language: 'tr',
    active: true,
    tags: ['malware'],
    ...partial,
  };
}

describe('usom news adapter', () => {
  it('strips html and truncates summary', () => {
    expect(stripUsomHtmlToSummary('<p>Hello &amp; world</p>')).toBe('Hello & world');
    const long = 'x'.repeat(400);
    expect(stripUsomHtmlToSummary(long).endsWith('…')).toBe(true);
  });

  it('builds unique portal links from slug or id', () => {
    expect(usomIncidentPublicUrl({ id: 1, slug: 'abc' })).toContain('incident=abc');
    expect(usomIncidentPublicUrl({ id: 99, slug: '' })).toContain('incident=99');
  });

  it('maps usom item to feed item', () => {
    const item = mapUsomItemToFeedItem(sample());
    expect(item?.source).toBe(USOM_NEWS_SOURCE_NAME);
    expect(item?.category).toBe('government');
    expect(item?.title).toBe('Sample USOM alert');
    expect(item?.summary).toBe('First paragraph of the alert.');
    expect(item?.link).toContain('incident=tr-26-0001');
  });

  it('caps mapped list length', () => {
    const many = Array.from({ length: USOM_NEWS_MAX_ITEMS + 5 }, (_, i) =>
      sample({ id: i + 1, slug: `s-${i}`, title: `T${i}` }),
    );
    expect(mapUsomItemsToFeedItems(many)).toHaveLength(USOM_NEWS_MAX_ITEMS);
  });
});
