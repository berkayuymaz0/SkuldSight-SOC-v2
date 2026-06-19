import { describe, expect, it } from 'vitest';

import { assertCatalogFeedUrl } from '@/services/feeds/news/fetch';
import { NEWS_SOURCE_CATALOG } from '@/shared/news-sources';

describe('catalog feed fetch guard', () => {
  it('allows catalog urls', () => {
    const source = NEWS_SOURCE_CATALOG[0]!;
    expect(assertCatalogFeedUrl(source.url).id).toBe(source.id);
  });

  it('rejects urls outside catalog', () => {
    expect(() => assertCatalogFeedUrl('https://evil.example/feed/')).toThrow(
      /not in approved catalog/,
    );
  });
});
