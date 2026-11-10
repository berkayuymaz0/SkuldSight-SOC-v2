import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertCatalogFeedUrl, rssReaderUserAgent } from '@/services/feeds/news/fetch';
import { NEWS_SOURCE_CATALOG } from '@/shared/news-sources';

describe('catalog feed fetch guard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('allows catalog urls', () => {
    const source = NEWS_SOURCE_CATALOG[0]!;
    expect(assertCatalogFeedUrl(source.url).id).toBe(source.id);
  });

  it('rejects urls outside catalog', () => {
    expect(() => assertCatalogFeedUrl('https://evil.example/feed/')).toThrow(
      /not in approved catalog/,
    );
  });

  it('builds RSS User-Agent from extension version', () => {
    vi.stubGlobal('chrome', {
      runtime: {
        getManifest: () => ({ version: '2.3.0' }),
      },
    });
    expect(rssReaderUserAgent()).toBe('SkuldSight-SOC/2.3.0 (RSS reader)');
  });
});
