import { describe, expect, it } from 'vitest';

import {
  defaultCatalogOrder,
  defaultEnabledSourceIds,
  getCatalogSourceById,
  getCatalogSourceByUrl,
  NEWS_SOURCE_CATALOG,
  newsSourceAllowedOrigins,
} from '@/shared/news-sources';
import { newsSourceTagHueForCatalogEntry } from '@/shared/news-tag-hue';

describe('news catalog', () => {
  it('has unique ids and https urls', () => {
    const ids = new Set<string>();
    for (const source of NEWS_SOURCE_CATALOG) {
      expect(source.id.length).toBeGreaterThan(0);
      expect(ids.has(source.id)).toBe(false);
      ids.add(source.id);
      expect(source.url.startsWith('https://')).toBe(true);
    }
  });

  it('resolves source by url with trailing slash normalization', () => {
    const source = getCatalogSourceByUrl('https://www.bleepingcomputer.com/feed');
    expect(source?.id).toBe('bleepingcomputer');
  });

  it('returns default enabled ids from catalog flags', () => {
    const enabled = defaultEnabledSourceIds();
    expect(enabled.length).toBeGreaterThan(0);
    for (const id of enabled) {
      expect(getCatalogSourceById(id)?.defaultEnabled).toBe(true);
    }
  });

  it('default order includes all catalog entries', () => {
    expect(defaultCatalogOrder().length).toBe(NEWS_SOURCE_CATALOG.length);
  });

  it('allowed origins include www and apex pairs for redirect safety', () => {
    const origins = newsSourceAllowedOrigins();
    expect(origins).toContain('https://www.bleepingcomputer.com');
    expect(origins).toContain('https://bleepingcomputer.com');
  });

  it('assigns distinct tag hues for catalog sources', () => {
    const hues = NEWS_SOURCE_CATALOG.map((source) => newsSourceTagHueForCatalogEntry(source));
    expect(new Set(hues).size).toBe(NEWS_SOURCE_CATALOG.length);
  });

  it('uses an explicit hue for USOM', () => {
    const usom = getCatalogSourceById('usom');
    expect(usom).toBeDefined();
    expect(newsSourceTagHueForCatalogEntry(usom!)).toBe(8);
  });

  it('includes USOM as government non-rss catalog source', () => {
    const usom = getCatalogSourceById('usom');
    expect(usom?.kind).toBe('usom');
    expect(usom?.category).toBe('government');
    expect(usom?.defaultEnabled).toBe(true);
    expect(defaultEnabledSourceIds()).toContain('usom');
  });
});
